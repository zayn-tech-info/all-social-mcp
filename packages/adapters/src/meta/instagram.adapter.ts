import type { Platform, PlatformCapability, SocialPostInput } from "@socialmcp/shared";
import type {
  PlatformAdapter,
  ValidationResult,
  PublishResult,
  PostStatusResult
} from "../base/platform-adapter.interface.js";
import { FACEBOOK_GRAPH_API_VERSION } from "./instagram-graph-version.js";
import {
  INSTAGRAM_MAX_CAPTION_LENGTH,
  INSTAGRAM_MAX_CAROUSEL_ITEMS,
  collectInstagramMediaUrls,
  resolveInstagramMediaType,
  resolveInstagramProduct,
  validateInstagramHttpsUrls
} from "./instagram-publish-options.js";

export { INSTAGRAM_MAX_CAPTION_LENGTH, INSTAGRAM_MAX_CAROUSEL_ITEMS };

export interface InstagramAdapterOptions {
  pollingIntervalMs?: number;
  pollingMaxRetries?: number;
}

export interface InstagramManagementResult<T = unknown> {
  ok: boolean;
  data?: T;
  errorCode?: string;
  errorMessage?: string;
  requestPayloadRedacted?: string;
  responsePayloadRedacted?: string;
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

function graphUrl(path: string): string {
  return `https://graph.facebook.com/${FACEBOOK_GRAPH_API_VERSION}/${path}`;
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
      supportsCarousel: true,
      supportsShortVideo: true,
      supportsLongVideo: true,
      supportsSchedulingNatively: false,
      supportsAnalytics: true,
      supportsComments: true,
      supportsReplies: true,
      supportsDelete: true,
      requiresPublicMediaUrl: true,
      maxTextLength: INSTAGRAM_MAX_CAPTION_LENGTH,
      maxMediaItems: INSTAGRAM_MAX_CAROUSEL_ITEMS,
      notes: [
        "Requires an Instagram Business or Creator account linked to a Facebook Page.",
        "OAuth: Facebook Login (META_*) with content publish, manage comments, manage insights, pages, business_management.",
        "Publish: IMAGE, VIDEO, REELS, CAROUSEL (≤10), STORIES (options.instagramProduct=STORIES).",
        "Management: list/get media, comments, reply/hide/delete comment, insights, content_publishing_limit.",
        "Links are included in the caption only (no separate link field).",
        "Scheduling via SocialMCP worker. Webhooks: POST /webhooks/instagram.",
        "Not in scope: DMs, shopping, Facebook Pages publisher.",
        "Rate limit: 100 API-published posts per 24-hour moving window."
      ]
    };
  }

  async validatePost(input: SocialPostInput): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const caption = composeInstagramCaption(input);
    const mediaUrls = collectInstagramMediaUrls(input.options);
    const mediaAssetCount = input.mediaAssetIds?.length ?? 0;
    const mediaCount = Math.max(mediaUrls.length, mediaAssetCount);
    const product = resolveInstagramProduct(input.options);

    if (mediaCount === 0) {
      errors.push("Instagram posts require at least one media URL.");
    }

    if (product === "STORIES" && mediaCount > 1) {
      errors.push("Instagram Stories support only one media item per publish.");
    }

    if (product === "FEED" && mediaCount > INSTAGRAM_MAX_CAROUSEL_ITEMS) {
      errors.push(
        `Instagram carousels cannot exceed ${INSTAGRAM_MAX_CAROUSEL_ITEMS} media items (got ${mediaCount}).`
      );
    }

    if (caption.length > INSTAGRAM_MAX_CAPTION_LENGTH) {
      errors.push(
        `Caption exceeds Instagram limit of ${INSTAGRAM_MAX_CAPTION_LENGTH} characters (length: ${caption.length}).`
      );
    }

    errors.push(...validateInstagramHttpsUrls(mediaUrls));

    if (input.link && caption.includes(input.link)) {
      warnings.push("Link will be included in the Instagram caption.");
    }

    if (mediaCount > 0 && !caption && product === "FEED") {
      warnings.push("Instagram allows empty captions, but a caption is recommended for engagement.");
    }

    const mediaType = resolveInstagramMediaType({
      contentType: input.contentType,
      options: input.options,
      mediaUrl: mediaUrls[0]
    });
    if (mediaType === "REELS") {
      warnings.push(
        "Reels appear on the Reels tab when Meta’s aspect/duration rules are met (typically 9:16, ~5–90s)."
      );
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
      const mediaUrls = collectInstagramMediaUrls(input.options);
      const product = resolveInstagramProduct(input.options);

      let containerId = "";
      let mediaKind = "IMAGE";

      if (product === "STORIES") {
        const mediaUrl = mediaUrls[0]!;
        const mediaType = resolveInstagramMediaType({
          contentType: input.contentType,
          options: input.options,
          mediaUrl
        });
        mediaKind = "STORIES";
        const params: Record<string, string> = {
          media_type: "STORIES"
        };
        if (mediaType === "IMAGE") {
          params.image_url = mediaUrl;
        } else {
          params.video_url = mediaUrl;
        }
        containerId = await this.createMediaContainer(igUserId, token, params);
      } else if (mediaUrls.length === 1) {
        const mediaUrl = mediaUrls[0]!;
        const mediaType = resolveInstagramMediaType({
          contentType: input.contentType,
          options: input.options,
          mediaUrl
        });
        mediaKind = mediaType;
        const params: Record<string, string> = { caption };
        if (mediaType === "IMAGE") {
          params.image_url = mediaUrl;
        } else {
          params.media_type = mediaType;
          params.video_url = mediaUrl;
        }
        containerId = await this.createMediaContainer(igUserId, token, params);
      } else {
        mediaKind = "CAROUSEL";
        const children: string[] = [];
        for (const url of mediaUrls) {
          const mediaType = resolveInstagramMediaType({
            options: input.options,
            mediaUrl: url
          });
          const childParams: Record<string, string> = {
            is_carousel_item: "true"
          };
          if (mediaType === "IMAGE") {
            childParams.image_url = url;
          } else {
            childParams.media_type = mediaType === "REELS" ? "VIDEO" : mediaType;
            childParams.video_url = url;
          }
          const childId = await this.createMediaContainer(igUserId, token, childParams);
          await this.pollContainerStatus(childId, token);
          children.push(childId);
        }

        containerId = await this.createMediaContainer(igUserId, token, {
          media_type: "CAROUSEL",
          children: children.join(","),
          caption
        });
      }

      await this.pollContainerStatus(containerId, token);
      const platformPostId = await this.publishContainer(igUserId, token, containerId);

      return {
        ok: true,
        platformPostId,
        requestPayloadRedacted: JSON.stringify({
          media_kind: mediaKind,
          media_count: mediaUrls.length,
          caption_length: caption.length,
          product,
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

  async getPostStatus(platformPostId: string, token: string): Promise<PostStatusResult> {
    try {
      const params = new URLSearchParams({
        fields: "id,media_type,timestamp,permalink",
        access_token: token
      });
      const response = await fetch(graphUrl(`${encodeURIComponent(platformPostId)}?${params}`), {
        method: "GET"
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return { status: "reconnect_required", lastError: "Instagram authentication failed." };
        }
        return { status: "failed", lastError: `Failed to fetch Instagram media: ${response.status}` };
      }
      return { status: "published", platformPostId };
    } catch (error: unknown) {
      return {
        status: "failed",
        lastError: error instanceof Error ? error.message : "Unknown Instagram status error"
      };
    }
  }

  async listMedia(
    igUserId: string,
    token: string,
    options?: { limit?: number }
  ): Promise<InstagramManagementResult<{ data: unknown[]; paging?: unknown }>> {
    try {
      const params = new URLSearchParams({
        fields: "id,caption,media_type,media_url,permalink,timestamp,username",
        access_token: token
      });
      if (options?.limit != null) {
        params.set("limit", String(options.limit));
      }
      const response = await fetch(graphUrl(`${encodeURIComponent(igUserId)}/media?${params}`), {
        method: "GET"
      });
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "list media");
      }
      const body = (await response.json()) as { data?: unknown[]; paging?: unknown };
      return {
        ok: true,
        data: { data: body.data ?? [], paging: body.paging },
        responsePayloadRedacted: JSON.stringify({ count: body.data?.length ?? 0 })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async getMedia(
    mediaId: string,
    token: string
  ): Promise<InstagramManagementResult<Record<string, unknown>>> {
    try {
      const params = new URLSearchParams({
        fields: "id,caption,media_type,media_url,permalink,timestamp,username,like_count,comments_count",
        access_token: token
      });
      const response = await fetch(graphUrl(`${encodeURIComponent(mediaId)}?${params}`), {
        method: "GET"
      });
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "get media");
      }
      const body = (await response.json()) as Record<string, unknown>;
      return {
        ok: true,
        data: body,
        responsePayloadRedacted: JSON.stringify({ id: body.id ?? mediaId })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async listComments(
    mediaId: string,
    token: string
  ): Promise<InstagramManagementResult<{ data: unknown[]; paging?: unknown }>> {
    try {
      const params = new URLSearchParams({
        fields: "id,text,timestamp,username,like_count,replies",
        access_token: token
      });
      const response = await fetch(
        graphUrl(`${encodeURIComponent(mediaId)}/comments?${params}`),
        { method: "GET" }
      );
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "list comments");
      }
      const body = (await response.json()) as { data?: unknown[]; paging?: unknown };
      return {
        ok: true,
        data: { data: body.data ?? [], paging: body.paging },
        responsePayloadRedacted: JSON.stringify({ count: body.data?.length ?? 0 })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async replyToComment(
    mediaOrCommentId: string,
    text: string,
    token: string
  ): Promise<InstagramManagementResult<{ id?: string }>> {
    try {
      const body = new URLSearchParams({
        message: text.trim(),
        access_token: token
      });
      const response = await fetch(
        graphUrl(`${encodeURIComponent(mediaOrCommentId)}/replies`),
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: body.toString()
        }
      );
      if (!response.ok) {
        // Fallback: create top-level comment on media
        const fallback = await fetch(graphUrl(`${encodeURIComponent(mediaOrCommentId)}/comments`), {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: body.toString()
        });
        if (!fallback.ok) {
          throw mapHttpError(fallback.status, await fallback.text(), "reply to comment");
        }
        const data = (await fallback.json()) as { id?: string };
        return {
          ok: true,
          data,
          requestPayloadRedacted: JSON.stringify({ target: mediaOrCommentId, text_length: text.length }),
          responsePayloadRedacted: JSON.stringify({ id: data.id ?? null })
        };
      }
      const data = (await response.json()) as { id?: string };
      return {
        ok: true,
        data,
        requestPayloadRedacted: JSON.stringify({ target: mediaOrCommentId, text_length: text.length }),
        responsePayloadRedacted: JSON.stringify({ id: data.id ?? null })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async hideComment(
    commentId: string,
    hide: boolean,
    token: string
  ): Promise<InstagramManagementResult<{ success?: boolean }>> {
    try {
      const body = new URLSearchParams({
        hide: hide ? "true" : "false",
        access_token: token
      });
      const response = await fetch(graphUrl(encodeURIComponent(commentId)), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString()
      });
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "hide comment");
      }
      return {
        ok: true,
        data: { success: true },
        requestPayloadRedacted: JSON.stringify({ comment_id: commentId, hide }),
        responsePayloadRedacted: JSON.stringify({ success: true })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async deleteComment(
    commentId: string,
    token: string
  ): Promise<InstagramManagementResult<{ success?: boolean }>> {
    try {
      const params = new URLSearchParams({ access_token: token });
      const response = await fetch(graphUrl(`${encodeURIComponent(commentId)}?${params}`), {
        method: "DELETE"
      });
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "delete comment");
      }
      return {
        ok: true,
        data: { success: true },
        requestPayloadRedacted: JSON.stringify({ comment_id: commentId }),
        responsePayloadRedacted: JSON.stringify({ success: true })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async deleteMedia(
    mediaId: string,
    token: string
  ): Promise<InstagramManagementResult<{ success?: boolean }>> {
    try {
      const params = new URLSearchParams({ access_token: token });
      const response = await fetch(graphUrl(`${encodeURIComponent(mediaId)}?${params}`), {
        method: "DELETE"
      });
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "delete media");
      }
      return {
        ok: true,
        data: { success: true },
        requestPayloadRedacted: JSON.stringify({ media_id: mediaId }),
        responsePayloadRedacted: JSON.stringify({ success: true })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async getMediaInsights(
    mediaId: string,
    token: string,
    metrics: string[] = ["impressions", "reach", "likes", "comments", "saved", "shares"]
  ): Promise<InstagramManagementResult<{ data: unknown[] }>> {
    try {
      const params = new URLSearchParams({
        metric: metrics.join(","),
        access_token: token
      });
      const response = await fetch(
        graphUrl(`${encodeURIComponent(mediaId)}/insights?${params}`),
        { method: "GET" }
      );
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "media insights");
      }
      const body = (await response.json()) as { data?: unknown[] };
      return {
        ok: true,
        data: { data: body.data ?? [] },
        requestPayloadRedacted: JSON.stringify({ media_id: mediaId, metrics }),
        responsePayloadRedacted: JSON.stringify({ metric_count: body.data?.length ?? 0 })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async getAccountInsights(
    igUserId: string,
    token: string,
    metrics: string[] = ["impressions", "reach", "profile_views"]
  ): Promise<InstagramManagementResult<{ data: unknown[] }>> {
    try {
      const params = new URLSearchParams({
        metric: metrics.join(","),
        period: "day",
        access_token: token
      });
      const response = await fetch(
        graphUrl(`${encodeURIComponent(igUserId)}/insights?${params}`),
        { method: "GET" }
      );
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "account insights");
      }
      const body = (await response.json()) as { data?: unknown[] };
      return {
        ok: true,
        data: { data: body.data ?? [] },
        requestPayloadRedacted: JSON.stringify({ metrics }),
        responsePayloadRedacted: JSON.stringify({ metric_count: body.data?.length ?? 0 })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async getPublishingLimit(
    igUserId: string,
    token: string
  ): Promise<InstagramManagementResult<{ data: unknown }>> {
    try {
      const params = new URLSearchParams({
        fields: "quota_usage,config",
        access_token: token
      });
      const response = await fetch(
        graphUrl(`${encodeURIComponent(igUserId)}/content_publishing_limit?${params}`),
        { method: "GET" }
      );
      if (!response.ok) {
        throw mapHttpError(response.status, await response.text(), "publishing limit");
      }
      const body = (await response.json()) as { data?: unknown };
      return {
        ok: true,
        data: { data: body.data ?? body },
        responsePayloadRedacted: JSON.stringify({ ok: true })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  private toManagementError<T = unknown>(error: unknown): InstagramManagementResult<T> {
    const err = error as { code?: string; message?: string };
    return {
      ok: false,
      errorCode: err.code ?? "INSTAGRAM_API_ERROR",
      errorMessage: err.message ?? "Instagram API request failed."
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

    const response = await fetch(graphUrl(`${igUserId}/media`), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });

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
      const response = await fetch(graphUrl(`${containerId}?${params.toString()}`), {
        method: "GET"
      });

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

    const response = await fetch(graphUrl(`${igUserId}/media_publish`), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });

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
