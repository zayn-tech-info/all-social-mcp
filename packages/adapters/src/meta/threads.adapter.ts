import type { Platform, PlatformCapability, SocialPostInput } from "@socialmcp/shared";
import type { PlatformAdapter, ValidationResult, PublishResult, PostStatusResult } from "../base/platform-adapter.interface.js";
import {
  appendThreadsPublishExtras,
  parseThreadsPublishExtras,
  validateThreadsPublishExtras
} from "./threads-publish-options.js";

export interface ThreadsAdapterOptions {
  pollingIntervalMs?: number;
  pollingMaxRetries?: number;
}

export function composeThreadsText(input: Pick<SocialPostInput, "text" | "link">): string {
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
  const err = new Error(`Threads ${action} failed: ${status} - ${errorText}`);
  if (status === 401 || status === 403) {
    (err as Error & { code?: string }).code = "AUTH_ERROR";
  } else if (status === 429) {
    (err as Error & { code?: string }).code = "RATE_LIMITED";
  } else if (action === "container creation") {
    (err as Error & { code?: string }).code = "CONTAINER_CREATION_FAILED";
  } else if (action === "publishing action") {
    (err as Error & { code?: string }).code = "PUBLISH_EXECUTION_FAILED";
  } else if (action === "delete") {
    (err as Error & { code?: string }).code = "DELETE_FAILED";
  } else {
    (err as Error & { code?: string }).code = "THREADS_API_ERROR";
  }
  return err;
}

export const DEFAULT_THREADS_POST_FIELDS =
  "id,media_type,text,permalink,timestamp,username,media_url,thumbnail_url,shortcode";

export const DEFAULT_MEDIA_INSIGHT_METRICS = [
  "likes",
  "replies",
  "reposts",
  "quotes",
  "views",
  "shares"
] as const;
export const DEFAULT_USER_INSIGHT_METRICS = [
  "views",
  "likes",
  "replies",
  "reposts",
  "quotes",
  "clicks",
  "followers_count",
  "follower_demographics"
] as const;

export interface ThreadsManagementResult<T = unknown> {
  ok: boolean;
  data?: T;
  errorCode?: string;
  errorMessage?: string;
  requestPayloadRedacted?: string;
  responsePayloadRedacted?: string;
}

export interface ThreadsListPostsOptions {
  limit?: number;
  fields?: string;
  since?: string;
  until?: string;
}

export interface ThreadsReplyInput {
  replyToId: string;
  text: string;
  mediaUrls?: string[];
  publishExtras?: ReturnType<typeof parseThreadsPublishExtras>;
}

export interface ThreadsListMentionsOptions {
  limit?: number;
  fields?: string;
  since?: string;
  until?: string;
}

export interface ThreadsPendingRepliesOptions {
  approvalStatus?: "pending" | "ignored";
  reverse?: boolean;
  fields?: string;
}

export interface ThreadsSearchOptions {
  q: string;
  searchMode?: "KEYWORD" | "TAG";
  authorUsername?: string;
  since?: string;
  until?: string;
  limit?: number;
}

export interface ThreadsProfilePostsOptions {
  limit?: number;
  fields?: string;
  since?: string;
  until?: string;
}

export class ThreadsAdapter implements PlatformAdapter {
  readonly platform: Platform = "threads";
  private readonly pollingIntervalMs: number;
  private readonly pollingMaxRetries: number;

  constructor(options?: ThreadsAdapterOptions) {
    // Faster local polling than Meta's "once per minute" guidance; still capped (~60s).
    this.pollingIntervalMs = options?.pollingIntervalMs ?? 5000;
    this.pollingMaxRetries = options?.pollingMaxRetries ?? 12;
  }

  getCapabilities(): PlatformCapability {
    return {
      platform: "threads",
      status: "available",
      supportsText: true,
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
      maxTextLength: 500,
      maxMediaItems: 20,
      notes: [
        "Media assets must be served over publicly accessible HTTPS URLs (options.mediaUrls or mediaAssets.publicUrl).",
        "Links are appended to post text (Threads has no separate link field for TEXT containers).",
        "Rate limit: 250 API-published posts per 24-hour moving window.",
        "Replies: 1000/24h; deletes: 100/24h.",
        "Carousels support a mix of up to 20 images and videos.",
        "Container status is polled every 5s for up to ~60s by default.",
        "Management: list posts, fetch replies, reply, hide reply, delete, insights, publishing limits, mentions, pending replies, profile discovery, keyword search."
      ]
    };
  }

  async validatePost(input: SocialPostInput): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const composedText = composeThreadsText(input);
    const mediaUrls: string[] = (input.options?.mediaUrls as string[]) ?? [];
    const publishExtras = parseThreadsPublishExtras(input.options);
    errors.push(...validateThreadsPublishExtras(publishExtras));

    if (input.options?.replyControl != null && !publishExtras.replyControl) {
      errors.push("Invalid replyControl value for Threads publish options.");
    }

    if (!composedText && mediaUrls.length === 0 && (!input.mediaAssetIds || input.mediaAssetIds.length === 0)) {
      errors.push("Threads posts require at least text, a link, or media attachments.");
    }

    if (composedText.length > 500) {
      errors.push(`Text exceeds Threads limit of 500 characters (length: ${composedText.length}).`);
    }

    if (mediaUrls.length > 0) {
      if (mediaUrls.length > 20) {
        errors.push("Threads carousels cannot exceed 20 media items.");
      }

      for (const url of mediaUrls) {
        try {
          const parsed = new URL(url);
          if (parsed.protocol !== "https:") {
            errors.push(`Threads media URLs must use secure HTTPS: "${url}"`);
          }
        } catch {
          errors.push(`Invalid media URL format: "${url}"`);
        }
      }
    }

    if (input.link && !composedText.includes(input.link)) {
      warnings.push("Link will be appended to the post text for Threads publishing.");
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
    const composedText = composeThreadsText(input);
    const publishInput: SocialPostInput = {
      ...input,
      text: composedText || undefined
    };

    const valResult = await this.validatePost(publishInput);
    if (!valResult.valid) {
      return {
        ok: false,
        errorCode: "VALIDATION_FAILED",
        errorMessage: valResult.errors.join(" ")
      };
    }

    try {
      const threadsUserId = await this.resolveThreadsUserId(token, platformAccountId);
      const mediaUrls: string[] = (input.options?.mediaUrls as string[]) ?? [];
      const publishExtras = parseThreadsPublishExtras(input.options);
      let containerId = "";

      if (mediaUrls.length === 0) {
        const params: Record<string, unknown> = {
          media_type: "TEXT",
          text: composedText
        };
        appendThreadsPublishExtras(params, publishExtras);
        containerId = await this.createContainer(threadsUserId, token, params);
      } else if (mediaUrls.length === 1) {
        const mediaUrl = mediaUrls[0]!;
        const isVideo =
          input.contentType === "short_video" ||
          input.contentType === "long_video" ||
          Boolean(mediaUrl.toLowerCase().match(/\.(mp4|mov)$/));
        const params: Record<string, unknown> = {
          media_type: isVideo ? "VIDEO" : "IMAGE",
          text: composedText,
          [isVideo ? "video_url" : "image_url"]: mediaUrl
        };
        appendThreadsPublishExtras(params, publishExtras);
        containerId = await this.createContainer(threadsUserId, token, params);
      } else {
        const childrenIds: string[] = [];

        for (const url of mediaUrls) {
          const isVideo = Boolean(url.toLowerCase().match(/\.(mp4|mov)$/));
          const childId = await this.createContainer(threadsUserId, token, {
            media_type: isVideo ? "VIDEO" : "IMAGE",
            [isVideo ? "video_url" : "image_url"]: url,
            is_carousel_item: "true"
          });
          childrenIds.push(childId);
        }

        const params: Record<string, unknown> = {
          media_type: "CAROUSEL",
          text: composedText,
          children: childrenIds
        };
        appendThreadsPublishExtras(params, publishExtras);
        containerId = await this.createContainer(threadsUserId, token, params);
      }

      await this.pollContainerStatus(containerId, token);
      const platformPostId = await this.executePublish(threadsUserId, token, containerId);

      return {
        ok: true,
        platformPostId,
        requestPayloadRedacted: JSON.stringify({
          media_type: mediaUrls.length > 1 ? "CAROUSEL" : mediaUrls.length === 1 ? "MEDIA" : "TEXT",
          text_length: composedText.length,
          media_count: mediaUrls.length,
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
        errorMessage: err.message ?? "An unknown error occurred during Threads publishing."
      };
    }
  }

  async getPostStatus(platformPostId: string, token: string): Promise<PostStatusResult> {
    try {
      const response = await fetch(
        `https://graph.threads.net/v1.0/${platformPostId}?fields=id,media_product_type,timestamp&access_token=${token}`,
        { method: "GET" }
      );

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return { status: "reconnect_required", lastError: "Authentication failed or token expired." };
        }
        if (response.status === 429) {
          return { status: "failed", lastError: "Threads rate limit exceeded while fetching post status." };
        }
        return { status: "failed", lastError: `Failed to fetch status: ${response.statusText}` };
      }

      return {
        status: "published",
        platformPostId
      };
    } catch (error: unknown) {
      return {
        status: "failed",
        lastError: error instanceof Error ? error.message : "Unknown status error"
      };
    }
  }

  async listPosts(
    token: string,
    options?: ThreadsListPostsOptions
  ): Promise<ThreadsManagementResult<{ data: unknown[]; paging?: unknown }>> {
    try {
      const url = new URL("https://graph.threads.net/v1.0/me/threads");
      url.searchParams.set("access_token", token);
      url.searchParams.set("fields", options?.fields ?? DEFAULT_THREADS_POST_FIELDS);
      if (options?.limit != null) {
        url.searchParams.set("limit", String(options.limit));
      }
      if (options?.since) {
        url.searchParams.set("since", options.since);
      }
      if (options?.until) {
        url.searchParams.set("until", options.until);
      }

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "list posts");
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

  async getPost(mediaId: string, token: string): Promise<ThreadsManagementResult<Record<string, unknown>>> {
    try {
      const url = new URL(`https://graph.threads.net/v1.0/${encodeURIComponent(mediaId)}`);
      url.searchParams.set("access_token", token);
      url.searchParams.set("fields", DEFAULT_THREADS_POST_FIELDS);

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "get post");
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

  async listReplies(
    mediaId: string,
    token: string
  ): Promise<ThreadsManagementResult<{ data: unknown[]; paging?: unknown }>> {
    return this.fetchPagedCollection(`https://graph.threads.net/v1.0/${encodeURIComponent(mediaId)}/replies`, token, "list replies");
  }

  async listConversation(
    mediaId: string,
    token: string
  ): Promise<ThreadsManagementResult<{ data: unknown[]; paging?: unknown }>> {
    return this.fetchPagedCollection(
      `https://graph.threads.net/v1.0/${encodeURIComponent(mediaId)}/conversation`,
      token,
      "list conversation"
    );
  }

  async replyToPost(
    input: ThreadsReplyInput,
    token: string,
    platformAccountId: string
  ): Promise<PublishResult> {
    const text = input.text.trim();
    if (!text && (!input.mediaUrls || input.mediaUrls.length === 0)) {
      return {
        ok: false,
        errorCode: "VALIDATION_FAILED",
        errorMessage: "Reply requires text or media URLs."
      };
    }
    if (text.length > 500) {
      return {
        ok: false,
        errorCode: "VALIDATION_FAILED",
        errorMessage: `Reply text exceeds Threads limit of 500 characters (length: ${text.length}).`
      };
    }
    if (input.mediaUrls && input.mediaUrls.length > 20) {
      return {
        ok: false,
        errorCode: "VALIDATION_FAILED",
        errorMessage: "Reply carousels cannot exceed 20 media items."
      };
    }

    try {
      const threadsUserId = await this.resolveThreadsUserId(token, platformAccountId);
      const mediaUrls = input.mediaUrls ?? [];
      const publishExtras = input.publishExtras ?? {};
      let containerId = "";

      if (mediaUrls.length === 0) {
        const params: Record<string, unknown> = {
          media_type: "TEXT",
          text,
          reply_to_id: input.replyToId
        };
        appendThreadsPublishExtras(params, publishExtras);
        containerId = await this.createContainer(threadsUserId, token, params);
      } else if (mediaUrls.length === 1) {
        const mediaUrl = mediaUrls[0]!;
        const isVideo = Boolean(mediaUrl.toLowerCase().match(/\.(mp4|mov)$/));
        const params: Record<string, unknown> = {
          media_type: isVideo ? "VIDEO" : "IMAGE",
          text,
          reply_to_id: input.replyToId,
          [isVideo ? "video_url" : "image_url"]: mediaUrl
        };
        appendThreadsPublishExtras(params, publishExtras);
        containerId = await this.createContainer(threadsUserId, token, params);
      } else {
        const childrenIds: string[] = [];
        for (const url of mediaUrls) {
          const isVideo = Boolean(url.toLowerCase().match(/\.(mp4|mov)$/));
          const childId = await this.createContainer(threadsUserId, token, {
            media_type: isVideo ? "VIDEO" : "IMAGE",
            [isVideo ? "video_url" : "image_url"]: url,
            is_carousel_item: "true"
          });
          childrenIds.push(childId);
        }

        const params: Record<string, unknown> = {
          media_type: "CAROUSEL",
          text,
          reply_to_id: input.replyToId,
          children: childrenIds
        };
        appendThreadsPublishExtras(params, publishExtras);
        containerId = await this.createContainer(threadsUserId, token, params);
      }

      await this.pollContainerStatus(containerId, token);
      const platformPostId = await this.executePublish(threadsUserId, token, containerId);

      return {
        ok: true,
        platformPostId,
        requestPayloadRedacted: JSON.stringify({
          reply_to_id: input.replyToId,
          text_length: text.length,
          media_count: mediaUrls.length
        }),
        responsePayloadRedacted: JSON.stringify({ status: "success", platform_post_id: platformPostId })
      };
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      return {
        ok: false,
        errorCode: err.code ?? "REPLY_FAILED",
        errorMessage: err.message ?? "Threads reply failed."
      };
    }
  }

  async hideReply(
    replyId: string,
    hide: boolean,
    token: string
  ): Promise<ThreadsManagementResult<{ success?: boolean }>> {
    try {
      const url = new URL(`https://graph.threads.net/v1.0/${encodeURIComponent(replyId)}/manage_reply`);
      url.searchParams.set("access_token", token);
      url.searchParams.set("hide", hide ? "true" : "false");

      const response = await fetch(url.toString(), { method: "POST" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "hide reply");
      }

      const body = (await response.json()) as { success?: boolean };
      return {
        ok: true,
        data: body,
        requestPayloadRedacted: JSON.stringify({ reply_id: replyId, hide }),
        responsePayloadRedacted: JSON.stringify({ success: body.success ?? true })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async deletePost(mediaId: string, token: string): Promise<ThreadsManagementResult<{ success?: boolean; deleted_id?: string }>> {
    try {
      const url = new URL(`https://graph.threads.net/v1.0/${encodeURIComponent(mediaId)}`);
      url.searchParams.set("access_token", token);

      const response = await fetch(url.toString(), { method: "DELETE" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "delete");
      }

      const body = (await response.json()) as { success?: boolean; deleted_id?: string };
      return {
        ok: true,
        data: body,
        requestPayloadRedacted: JSON.stringify({ media_id: mediaId }),
        responsePayloadRedacted: JSON.stringify({
          success: body.success ?? true,
          deleted_id: body.deleted_id ?? mediaId
        })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async getMediaInsights(
    mediaId: string,
    token: string,
    metrics: string[] = [...DEFAULT_MEDIA_INSIGHT_METRICS]
  ): Promise<ThreadsManagementResult<{ data: unknown[] }>> {
    try {
      const url = new URL(`https://graph.threads.net/v1.0/${encodeURIComponent(mediaId)}/insights`);
      url.searchParams.set("access_token", token);
      url.searchParams.set("metric", metrics.join(","));

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "media insights");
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

  async getUserInsights(
    token: string,
    metrics: string[] = [...DEFAULT_USER_INSIGHT_METRICS],
    options?: { since?: number; until?: number }
  ): Promise<ThreadsManagementResult<{ data: unknown[] }>> {
    try {
      const url = new URL("https://graph.threads.net/v1.0/me/threads_insights");
      url.searchParams.set("access_token", token);
      url.searchParams.set("metric", metrics.join(","));
      if (options?.since != null) {
        url.searchParams.set("since", String(options.since));
      }
      if (options?.until != null) {
        url.searchParams.set("until", String(options.until));
      }

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "user insights");
      }

      const body = (await response.json()) as { data?: unknown[] };
      return {
        ok: true,
        data: { data: body.data ?? [] },
        requestPayloadRedacted: JSON.stringify({ metrics, since: options?.since ?? null, until: options?.until ?? null }),
        responsePayloadRedacted: JSON.stringify({ metric_count: body.data?.length ?? 0 })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async getPublishingLimit(
    token: string,
    fields =
      "quota_usage,config,reply_quota_usage,reply_config,delete_quota_usage,delete_config"
  ): Promise<ThreadsManagementResult<{ data: unknown[] }>> {
    try {
      const url = new URL("https://graph.threads.net/v1.0/me/threads_publishing_limit");
      url.searchParams.set("access_token", token);
      url.searchParams.set("fields", fields);

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "publishing limit");
      }

      const body = (await response.json()) as { data?: unknown[] };
      return {
        ok: true,
        data: { data: body.data ?? [] },
        responsePayloadRedacted: JSON.stringify({ rows: body.data?.length ?? 0 })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async listMentions(
    token: string,
    options?: ThreadsListMentionsOptions
  ): Promise<ThreadsManagementResult<{ data: unknown[]; paging?: unknown }>> {
    try {
      const url = new URL("https://graph.threads.net/v1.0/me/mentions");
      url.searchParams.set("access_token", token);
      url.searchParams.set("fields", options?.fields ?? DEFAULT_THREADS_POST_FIELDS);
      if (options?.limit != null) {
        url.searchParams.set("limit", String(options.limit));
      }
      if (options?.since) {
        url.searchParams.set("since", options.since);
      }
      if (options?.until) {
        url.searchParams.set("until", options.until);
      }

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "list mentions");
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

  async listPendingReplies(
    mediaId: string,
    token: string,
    options?: ThreadsPendingRepliesOptions
  ): Promise<ThreadsManagementResult<{ data: unknown[]; paging?: unknown }>> {
    try {
      const url = new URL(
        `https://graph.threads.net/v1.0/${encodeURIComponent(mediaId)}/pending_replies`
      );
      url.searchParams.set("access_token", token);
      url.searchParams.set(
        "fields",
        options?.fields ??
          "id,text,timestamp,media_product_type,media_type,shortcode,has_replies,is_reply,hide_status,reply_approval_status"
      );
      if (options?.approvalStatus) {
        url.searchParams.set("approval_status", options.approvalStatus);
      }
      if (options?.reverse != null) {
        url.searchParams.set("reverse", options.reverse ? "true" : "false");
      }

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "list pending replies");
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

  async managePendingReply(
    replyId: string,
    approve: boolean,
    token: string
  ): Promise<ThreadsManagementResult<{ success?: boolean }>> {
    try {
      const url = new URL(
        `https://graph.threads.net/v1.0/${encodeURIComponent(replyId)}/manage_pending_reply`
      );
      url.searchParams.set("access_token", token);
      url.searchParams.set("approve", approve ? "true" : "false");

      const response = await fetch(url.toString(), { method: "POST" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "manage pending reply");
      }

      const body = (await response.json()) as { success?: boolean };
      return {
        ok: true,
        data: body,
        requestPayloadRedacted: JSON.stringify({ reply_id: replyId, approve }),
        responsePayloadRedacted: JSON.stringify({ success: body.success ?? true })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async lookupProfile(
    username: string,
    token: string
  ): Promise<ThreadsManagementResult<Record<string, unknown>>> {
    try {
      const url = new URL("https://graph.threads.net/v1.0/profile_lookup");
      url.searchParams.set("access_token", token);
      url.searchParams.set("username", username.replace(/^@/, ""));

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "profile lookup");
      }

      const body = (await response.json()) as Record<string, unknown>;
      return {
        ok: true,
        data: body,
        requestPayloadRedacted: JSON.stringify({ username }),
        responsePayloadRedacted: JSON.stringify({ username: body.username ?? username })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async listProfilePosts(
    username: string,
    token: string,
    options?: ThreadsProfilePostsOptions
  ): Promise<ThreadsManagementResult<{ data: unknown[]; paging?: unknown }>> {
    try {
      const url = new URL("https://graph.threads.net/v1.0/profile_posts");
      url.searchParams.set("access_token", token);
      url.searchParams.set("username", username.replace(/^@/, ""));
      url.searchParams.set("fields", options?.fields ?? DEFAULT_THREADS_POST_FIELDS);
      if (options?.limit != null) {
        url.searchParams.set("limit", String(options.limit));
      }
      if (options?.since) {
        url.searchParams.set("since", options.since);
      }
      if (options?.until) {
        url.searchParams.set("until", options.until);
      }

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "list profile posts");
      }

      const body = (await response.json()) as { data?: unknown[]; paging?: unknown };
      return {
        ok: true,
        data: { data: body.data ?? [], paging: body.paging },
        requestPayloadRedacted: JSON.stringify({ username }),
        responsePayloadRedacted: JSON.stringify({ count: body.data?.length ?? 0 })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async searchThreads(
    token: string,
    options: ThreadsSearchOptions
  ): Promise<ThreadsManagementResult<{ data: unknown[]; paging?: unknown }>> {
    try {
      const url = new URL("https://graph.threads.net/v1.0/keyword_search");
      url.searchParams.set("access_token", token);
      url.searchParams.set("q", options.q);
      if (options.searchMode) {
        url.searchParams.set("search_mode", options.searchMode);
      }
      if (options.authorUsername) {
        url.searchParams.set("author_username", options.authorUsername.replace(/^@/, ""));
      }
      if (options.since) {
        url.searchParams.set("since", options.since);
      }
      if (options.until) {
        url.searchParams.set("until", options.until);
      }
      if (options.limit != null) {
        url.searchParams.set("limit", String(options.limit));
      }

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "keyword search");
      }

      const body = (await response.json()) as { data?: unknown[]; paging?: unknown };
      return {
        ok: true,
        data: { data: body.data ?? [], paging: body.paging },
        requestPayloadRedacted: JSON.stringify({
          q: options.q,
          search_mode: options.searchMode ?? "KEYWORD"
        }),
        responsePayloadRedacted: JSON.stringify({ count: body.data?.length ?? 0 })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  async getOEmbed(postUrl: string): Promise<ThreadsManagementResult<Record<string, unknown>>> {
    try {
      const url = new URL("https://graph.threads.net/v1.0/oembed");
      url.searchParams.set("url", postUrl);

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "oembed");
      }

      const body = (await response.json()) as Record<string, unknown>;
      return {
        ok: true,
        data: body,
        requestPayloadRedacted: JSON.stringify({ url: postUrl }),
        responsePayloadRedacted: JSON.stringify({ type: body.type ?? "rich" })
      };
    } catch (error: unknown) {
      return this.toManagementError(error);
    }
  }

  buildComposeIntentUrl(input: {
    text?: string;
    topicTag?: string;
    replyControl?: string;
    replyToUrl?: string;
  }): { url: string } {
    const url = new URL("https://www.threads.net/intent/post");
    if (input.text?.trim()) {
      url.searchParams.set("text", input.text.trim());
    }
    if (input.topicTag?.trim()) {
      url.searchParams.set("topic_tag", input.topicTag.trim());
    }
    if (input.replyControl?.trim()) {
      url.searchParams.set("reply_control", input.replyControl.trim());
    }
    if (input.replyToUrl?.trim()) {
      url.searchParams.set("reply_to", input.replyToUrl.trim());
    }
    return { url: url.toString() };
  }

  private async fetchPagedCollection(
    endpoint: string,
    token: string,
    action: string
  ): Promise<ThreadsManagementResult<{ data: unknown[]; paging?: unknown }>> {
    try {
      const url = new URL(endpoint);
      url.searchParams.set("access_token", token);

      const response = await fetch(url.toString(), { method: "GET" });
      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, action);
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

  private toManagementError<T = unknown>(error: unknown): ThreadsManagementResult<T> {
    const err = error as { code?: string; message?: string };
    return {
      ok: false,
      errorCode: err.code ?? "THREADS_API_ERROR",
      errorMessage: err.message ?? "Threads API request failed."
    };
  }

  private async resolveThreadsUserId(token: string, _fallbackAccountId: string): Promise<string> {
    try {
      const response = await fetch(
        `https://graph.threads.net/v1.0/me?fields=id&access_token=${encodeURIComponent(token)}`,
        { method: "GET" }
      );
      if (response.ok) {
        const data = (await response.json()) as { id?: string };
        if (data.id) {
          return String(data.id);
        }
      }
    } catch {
      // Fall through to the token-scoped /me alias.
    }

    return "me";
  }

  private async createContainer(
    userId: string,
    token: string,
    params: Record<string, unknown>
  ): Promise<string> {
    const url = new URL(`https://graph.threads.net/v1.0/${userId}/threads`);
    url.searchParams.set("access_token", token);

    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) {
        url.searchParams.set(key, value.join(","));
      } else if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }

    const response = await fetch(url.toString(), { method: "POST" });

    if (!response.ok) {
      const errorText = await response.text();
      throw mapHttpError(response.status, errorText, "container creation");
    }

    const data = (await response.json()) as { id: string };
    if (!data.id) {
      throw new Error("Threads API container creation response was missing 'id'.");
    }

    return data.id;
  }

  private async pollContainerStatus(containerId: string, token: string): Promise<void> {
    for (let attempt = 1; attempt <= this.pollingMaxRetries; attempt++) {
      const response = await fetch(
        `https://graph.threads.net/v1.0/${containerId}?fields=status,error_message&access_token=${token}`,
        { method: "GET" }
      );

      if (!response.ok) {
        const errorText = await response.text();
        if (response.status === 401 || response.status === 403) {
          throw mapHttpError(response.status, errorText, "container status");
        }
        if (response.status === 429) {
          throw mapHttpError(response.status, errorText, "container status");
        }
        throw new Error(`Failed to check container status: ${response.status} - ${errorText}`);
      }

      const data = (await response.json()) as { status: string; error_message?: string };

      if (data.status === "FINISHED") {
        return;
      }

      if (data.status === "ERROR") {
        const err = new Error(`Threads media processing failed: ${data.error_message ?? "Unknown error"}`);
        (err as Error & { code?: string }).code = "MEDIA_PROCESSING_FAILED";
        throw err;
      }

      if (data.status === "EXPIRED") {
        const err = new Error("Threads media container expired before publishing.");
        (err as Error & { code?: string }).code = "CONTAINER_EXPIRED";
        throw err;
      }

      await new Promise((resolve) => setTimeout(resolve, this.pollingIntervalMs));
    }

    const err = new Error(`Threads media container polling timed out after ${this.pollingMaxRetries} attempts.`);
    (err as Error & { code?: string }).code = "POLLING_TIMEOUT";
    throw err;
  }

  private async executePublish(userId: string, token: string, containerId: string): Promise<string> {
    const url = new URL(`https://graph.threads.net/v1.0/${userId}/threads_publish`);
    url.searchParams.set("access_token", token);
    url.searchParams.set("creation_id", containerId);

    const response = await fetch(url.toString(), { method: "POST" });

    if (!response.ok) {
      const errorText = await response.text();
      throw mapHttpError(response.status, errorText, "publishing action");
    }

    const data = (await response.json()) as { id: string };
    if (!data.id) {
      throw new Error("Threads API publishing action response was missing 'id'.");
    }

    return data.id;
  }
}
