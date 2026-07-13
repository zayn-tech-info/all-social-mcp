import type { Platform, PlatformCapability, SocialPostInput } from "@socialmcp/shared";
import type {
  PlatformAdapter,
  ValidationResult,
  PublishResult,
  PostStatusResult
} from "../base/platform-adapter.interface.js";
import { FACEBOOK_GRAPH_API_VERSION } from "./instagram-graph-version.js";

export const INSTAGRAM_MAX_CAPTION_LENGTH = 2200;

export interface InstagramAdapterOptions {
  pollingIntervalMs?: number;
  pollingMaxRetries?: number;
}

export function composeInstagramCaption(input: Pick<SocialPostInput, "text" | "link">): string {
  const parts: string[] = [];
  if (input.text?.trim()) {
    parts.push(input.text.trim());
  }
  if (input.link?.trim()) {
    parts.push(input.link.trim());
  }
  return parts.join("\n\n");
}

function collectMediaUrls(input: SocialPostInput): string[] {
  return (input.options?.mediaUrls as string[] | undefined) ?? [];
}

function mapHttpError(status: number, errorText: string, action: string): Error {
  const err = new Error(`Instagram ${action} failed: ${status} - ${errorText}`);
  if (status === 401 || status === 403) {
    (err as Error & { code?: string }).code = "AUTH_ERROR";
  } else if (status === 429) {
    (err as Error & { code?: string }).code = "RATE_LIMITED";
  } else if (action === "container creation") {
    (err as Error & { code?: string }).code = "CONTAINER_CREATION_FAILED";
  } else if (action === "container status polling") {
    (err as Error & { code?: string }).code = "CONTAINER_STATUS_FAILED";
  } else if (action === "publishing action") {
    (err as Error & { code?: string }).code = "PUBLISH_EXECUTION_FAILED";
  } else {
    (err as Error & { code?: string }).code = "INSTAGRAM_API_ERROR";
  }
  return err;
}

export class InstagramAdapter implements PlatformAdapter {
  readonly platform: Platform = "instagram";
  private readonly pollingIntervalMs: number;
  private readonly pollingMaxRetries: number;

  constructor(options?: InstagramAdapterOptions) {
    this.pollingIntervalMs = options?.pollingIntervalMs ?? 5000;
    this.pollingMaxRetries = options?.pollingMaxRetries ?? 24;
  }

  getCapabilities(): PlatformCapability {
    return {
      platform: "instagram",
      status: "available",
      supportsText: false,
      supportsLinks: true,
      supportsImages: true,
      supportsCarousel: false,
      supportsShortVideo: false,
      supportsLongVideo: false,
      supportsSchedulingNatively: false,
      supportsAnalytics: false,
      supportsComments: false,
      supportsReplies: false,
      supportsDelete: false,
      requiresPublicMediaUrl: true,
      maxTextLength: INSTAGRAM_MAX_CAPTION_LENGTH,
      maxMediaItems: 1,
      notes: [
        "Requires an Instagram Business or Creator account linked to a Facebook Page.",
        "OAuth uses Facebook Login with instagram_content_publish and business_management.",
        "v1 publishes a single JPEG image with caption; video and carousel are deferred.",
        "Links are included in the caption only.",
        "Scheduling is handled by the local SocialMCP worker.",
        "Content publishing rate limit: 100 API-published posts per 24-hour moving window."
      ]
    };
  }

  async validatePost(input: SocialPostInput): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const caption = composeInstagramCaption(input);
    const mediaUrls = collectMediaUrls(input);
    const mediaAssetCount = input.mediaAssetIds?.length ?? 0;
    const mediaCount = Math.max(mediaUrls.length, mediaAssetCount);

    if (mediaCount === 0) {
      errors.push("Instagram posts require at least one image URL.");
    }

    if (mediaUrls.length > 1 || mediaAssetCount > 1 || mediaCount > 1) {
      errors.push("Instagram v1 supports only one image per post.");
    }

    if (caption.length > INSTAGRAM_MAX_CAPTION_LENGTH) {
      errors.push(
        `Caption exceeds Instagram limit of ${INSTAGRAM_MAX_CAPTION_LENGTH} characters (length: ${caption.length}).`
      );
    }

    for (const url of mediaUrls) {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") {
          errors.push(`Instagram media URLs must use secure HTTPS: "${url}"`);
        }
      } catch {
        errors.push(`Invalid Instagram media URL format: "${url}"`);
      }
    }

    if (input.link && caption.includes(input.link)) {
      warnings.push("Link will be included in the Instagram caption.");
    }

    if (mediaCount > 0 && !caption) {
      warnings.push("Instagram allows empty captions, but a caption is recommended for engagement.");
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  async publishPost(
    input: SocialPostInput,
    token: string,
    platformAccountId: string
  ): Promise<PublishResult> {
    const caption = composeInstagramCaption(input);
    const valResult = await this.validatePost(input);
    if (!valResult.valid) {
      return {
        ok: false,
        errorCode: "VALIDATION_FAILED",
        errorMessage: valResult.errors.join(" ")
      };
    }

    try {
      const igUserId = platformAccountId;
      const mediaUrls = collectMediaUrls(input);
      const imageUrl = mediaUrls[0];
      if (!imageUrl) {
        return {
          ok: false,
          errorCode: "VALIDATION_FAILED",
          errorMessage: "Instagram publish requires one image URL."
        };
      }

      const containerId = await this.createMediaContainer(igUserId, token, {
        image_url: imageUrl,
        caption
      });

      await this.pollContainerStatus(containerId, token);
      const platformPostId = await this.publishContainer(igUserId, token, containerId);

      return {
        ok: true,
        platformPostId,
        requestPayloadRedacted: JSON.stringify({
          media_count: 1,
          caption_length: caption.length,
          has_link: Boolean(input.link)
        }),
        responsePayloadRedacted: JSON.stringify({
          status: "success",
          platform_post_id: platformPostId
        })
      };
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      return {
        ok: false,
        errorCode: err.code ?? "PUBLISHING_FAILED",
        errorMessage: err.message ?? "An unknown error occurred during Instagram publishing."
      };
    }
  }

  async getPostStatus(_platformPostId: string, _token: string): Promise<PostStatusResult> {
    // Pre wired for a future live lookup slice; MCP get_post_status uses local logs only in v1.
    return {
      status: "failed",
      lastError: "Live Instagram post lookup is not enabled in v1. Use local publish_logs."
    };
  }

  private async createMediaContainer(
    igUserId: string,
    token: string,
    params: Record<string, string>
  ): Promise<string> {
    const body = new URLSearchParams();
    body.set("access_token", token);

    for (const [key, value] of Object.entries(params)) {
      body.set(key, value);
    }

    const response = await fetch(
      `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}/${igUserId}/media`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString()
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw mapHttpError(response.status, errorText, "container creation");
    }

    const data = (await response.json()) as { id?: string };
    if (!data.id) {
      throw new Error("Instagram media container response was missing id.");
    }

    return data.id;
  }

  private async pollContainerStatus(containerId: string, token: string): Promise<void> {
    for (let attempt = 1; attempt <= this.pollingMaxRetries; attempt++) {
      const params = new URLSearchParams({
        fields: "status_code,status",
        access_token: token
      });
      const response = await fetch(
        `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}/${containerId}?${params.toString()}`,
        { method: "GET" }
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "container status polling");
      }

      const data = (await response.json()) as { status_code?: string; status?: string };
      const statusCode = data.status_code ?? data.status;

      if (statusCode === "FINISHED") {
        return;
      }

      if (statusCode === "ERROR" || statusCode === "EXPIRED") {
        throw new Error(`Instagram media container failed with status: ${statusCode}`);
      }

      if (attempt < this.pollingMaxRetries) {
        await new Promise((resolve) => setTimeout(resolve, this.pollingIntervalMs));
      }
    }

    throw new Error("Instagram media container did not finish processing in time.");
  }

  private async publishContainer(igUserId: string, token: string, containerId: string): Promise<string> {
    const body = new URLSearchParams({
      creation_id: containerId,
      access_token: token
    });

    const response = await fetch(
      `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}/${igUserId}/media_publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString()
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw mapHttpError(response.status, errorText, "publishing action");
    }

    const data = (await response.json()) as { id?: string };
    if (!data.id) {
      throw new Error("Instagram publish response was missing id.");
    }

    return data.id;
  }
}
