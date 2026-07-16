import type { Platform, PlatformCapability, SocialPostInput } from "@socialmcp/shared";
import type {
  PlatformAdapter,
  ValidationResult,
  PublishResult,
  PostStatusResult
} from "../base/platform-adapter.interface.js";
import {
  fetchMediaBinary,
  linkedInShareCategoryForKind,
  registerLinkedInUpload,
  uploadLinkedInBinary
} from "./linkedin-media.js";
import {
  normalizeLinkedInShareUrn,
  parseLinkedInPublishExtras,
  validateLinkedInPublishExtras
} from "./linkedin-publish-options.js";

export const LINKEDIN_MAX_TEXT_LENGTH = 3000;
export const LINKEDIN_MAX_MEDIA_ITEMS = 1;

export interface LinkedInEngageResult {
  ok: boolean;
  platformPostId?: string;
  errorCode?: string;
  errorMessage?: string;
  requestPayloadRedacted?: string;
  responsePayloadRedacted?: string;
}

export function personUrnFromAccountId(platformAccountId: string): string {
  const id = platformAccountId.trim();
  if (id.startsWith("urn:li:person:")) {
    return id;
  }
  return `urn:li:person:${id}`;
}

function mapHttpError(status: number, errorText: string, action: string): Error {
  const err = new Error(`LinkedIn ${action} failed: ${status} - ${errorText}`);
  if (status === 401) {
    (err as Error & { code?: string }).code = "AUTH_ERROR";
  } else if (status === 403) {
    const lower = errorText.toLowerCase();
    if (
      lower.includes("partner") ||
      lower.includes("product") ||
      lower.includes("permission") ||
      lower.includes("not enough permissions") ||
      lower.includes("access")
    ) {
      (err as Error & { code?: string }).code = "LINKEDIN_PRODUCT_RESTRICTED";
    } else {
      (err as Error & { code?: string }).code = "AUTH_ERROR";
    }
  } else if (status === 429) {
    (err as Error & { code?: string }).code = "RATE_LIMITED";
  } else {
    (err as Error & { code?: string }).code = "PUBLISH_EXECUTION_FAILED";
  }
  return err;
}

function collectMediaUrls(input: SocialPostInput): string[] {
  return (input.options?.mediaUrls as string[] | undefined) ?? [];
}

function restliEncodeUrn(urn: string): string {
  return encodeURIComponent(urn);
}

export class LinkedInAdapter implements PlatformAdapter {
  readonly platform: Platform = "linkedin_personal";

  getCapabilities(): PlatformCapability {
    return {
      platform: "linkedin_personal",
      status: "available",
      supportsText: true,
      supportsLinks: true,
      supportsImages: true,
      supportsCarousel: false,
      supportsShortVideo: true,
      supportsLongVideo: true,
      supportsSchedulingNatively: false,
      supportsAnalytics: false,
      supportsComments: true,
      supportsReplies: true,
      supportsDelete: false,
      requiresPublicMediaUrl: true,
      maxTextLength: LINKEDIN_MAX_TEXT_LENGTH,
      maxMediaItems: LINKEDIN_MAX_MEDIA_ITEMS,
      notes: [
        "Self-serve Share on LinkedIn + OpenID Connect only (not Community Management).",
        "Publish: text, ARTICLE/URL, single image/video via ugcPosts.",
        "Engage: comment and like via socialActions (w_member_social).",
        "Options: visibility PUBLIC|CONNECTIONS, articleTitle/articleDescription, mediaTitle/mediaDescription.",
        "No list/read/live status/delete/insights (r_member_social restricted).",
        "Company Pages out of scope.",
        "Share on LinkedIn rate limit: 150 member requests / day.",
        "Scheduling via SocialMCP worker (not LinkedIn native)."
      ]
    };
  }

  async validatePost(input: SocialPostInput): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const text = input.text?.trim() ?? "";
    const link = input.link?.trim() ?? "";
    const mediaUrls = collectMediaUrls(input);
    const mediaAssetCount = input.mediaAssetIds?.length ?? 0;
    const mediaCount = Math.max(mediaUrls.length, mediaAssetCount);
    errors.push(...validateLinkedInPublishExtras(input.options));

    if (!text && !link && mediaCount === 0) {
      errors.push("LinkedIn posts require at least text, a link, or one media URL.");
    }

    if (text.length > LINKEDIN_MAX_TEXT_LENGTH) {
      errors.push(
        `Text exceeds LinkedIn limit of ${LINKEDIN_MAX_TEXT_LENGTH} characters (length: ${text.length}).`
      );
    }

    if (mediaCount > LINKEDIN_MAX_MEDIA_ITEMS) {
      errors.push(
        `LinkedIn supports at most ${LINKEDIN_MAX_MEDIA_ITEMS} media item per post (got ${mediaCount}).`
      );
    }

    if (mediaUrls.length > 0) {
      for (const url of mediaUrls) {
        try {
          const parsed = new URL(url);
          if (parsed.protocol !== "https:") {
            errors.push(`LinkedIn media URLs must be HTTPS: "${url}"`);
          }
        } catch {
          errors.push(`Invalid LinkedIn media URL: "${url}"`);
        }
      }
    }

    if (mediaCount > 0 && !text) {
      errors.push("LinkedIn image/video posts require caption text.");
    }

    if (mediaCount > 0 && link) {
      errors.push("LinkedIn cannot combine a link (ARTICLE) with image/video media in one post.");
    }

    if (link && mediaCount === 0) {
      try {
        const parsed = new URL(link);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          errors.push(`LinkedIn link must be an http(s) URL: "${link}"`);
        }
      } catch {
        errors.push(`Invalid LinkedIn link URL: "${link}"`);
      }
      warnings.push("Link will be published as an ARTICLE share (originalUrl).");
    }

    if (mediaCount === 1 && text) {
      warnings.push(
        "Media will be uploaded to LinkedIn (registerUpload) and published as IMAGE or VIDEO with this caption."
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
    const validation = await this.validatePost(input);
    if (!validation.valid) {
      return {
        ok: false,
        errorCode: "VALIDATION_FAILED",
        errorMessage: validation.errors.join(" ")
      };
    }

    const text = input.text?.trim() ?? "";
    const link = input.link?.trim() ?? "";
    const mediaUrls = collectMediaUrls(input);
    const extras = parseLinkedInPublishExtras(input.options);
    const author = personUrnFromAccountId(platformAccountId);
    const hasLink = Boolean(link);
    const hasMedia = mediaUrls.length > 0;

    try {
      let mediaCategory: "NONE" | "ARTICLE" | "IMAGE" | "VIDEO" = hasLink ? "ARTICLE" : "NONE";
      const shareContent: Record<string, unknown> = {
        shareCommentary: {
          text: text || (hasLink ? link : "")
        },
        shareMediaCategory: mediaCategory
      };

      if (hasMedia) {
        const mediaUrl = mediaUrls[0]!;
        const fetched = await fetchMediaBinary(mediaUrl);
        const { asset, uploadUrl } = await registerLinkedInUpload({
          token,
          ownerUrn: author,
          kind: fetched.kind
        });
        await uploadLinkedInBinary({
          token,
          uploadUrl,
          bytes: fetched.bytes,
          contentType: fetched.contentType
        });

        mediaCategory = linkedInShareCategoryForKind(fetched.kind);
        shareContent.shareMediaCategory = mediaCategory;
        const mediaTitle = extras.mediaTitle ?? text.slice(0, 200);
        const mediaDescription = extras.mediaDescription ?? text.slice(0, 200);
        shareContent.media = [
          {
            status: "READY",
            description: { text: mediaDescription.slice(0, 200) },
            media: asset,
            title: { text: mediaTitle.slice(0, 200) }
          }
        ];
      } else if (hasLink) {
        const mediaItem: Record<string, unknown> = {
          status: "READY",
          originalUrl: link
        };
        const title = extras.articleTitle ?? (text ? text.slice(0, 200) : undefined);
        const description = extras.articleDescription;
        if (title) {
          mediaItem.title = { text: title.slice(0, 200) };
        }
        if (description) {
          mediaItem.description = { text: description.slice(0, 200) };
        }
        shareContent.media = [mediaItem];
      }

      const body = {
        author,
        lifecycleState: "PUBLISHED",
        specificContent: {
          "com.linkedin.ugc.ShareContent": shareContent
        },
        visibility: {
          "com.linkedin.ugc.MemberNetworkVisibility": extras.visibility
        }
      };

      const response = await fetch("https://api.linkedin.com/v2/ugcPosts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "X-Restli-Protocol-Version": "2.0.0"
        },
        body: JSON.stringify(body)
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "publishing");
      }

      const platformPostId =
        response.headers.get("x-restli-id") ??
        response.headers.get("X-RestLi-Id") ??
        undefined;

      const requestPayloadRedacted = JSON.stringify({
        media_category: mediaCategory,
        text_length: text.length,
        has_link: hasLink,
        has_media: hasMedia,
        visibility: extras.visibility
      });

      if (!platformPostId) {
        return {
          ok: false,
          errorCode: "PUBLISH_EXECUTION_FAILED",
          errorMessage: "LinkedIn ugcPosts response was missing X-RestLi-Id.",
          requestPayloadRedacted
        };
      }

      return {
        ok: true,
        platformPostId,
        requestPayloadRedacted,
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
        errorMessage: err.message ?? "An unknown error occurred during LinkedIn publishing."
      };
    }
  }

  async commentOnShare(
    token: string,
    input: { shareUrn: string; text: string; actorPersonUrn: string }
  ): Promise<LinkedInEngageResult> {
    const text = input.text.trim();
    if (!text) {
      return {
        ok: false,
        errorCode: "VALIDATION_FAILED",
        errorMessage: "LinkedIn comment requires non-empty text."
      };
    }
    if (text.length > LINKEDIN_MAX_TEXT_LENGTH) {
      return {
        ok: false,
        errorCode: "VALIDATION_FAILED",
        errorMessage: `Comment exceeds LinkedIn limit of ${LINKEDIN_MAX_TEXT_LENGTH} characters.`
      };
    }

    const shareUrn = normalizeLinkedInShareUrn(input.shareUrn);
    const actor = personUrnFromAccountId(input.actorPersonUrn);
    const requestPayloadRedacted = JSON.stringify({
      share_urn: shareUrn,
      text_length: text.length
    });

    try {
      const url = `https://api.linkedin.com/v2/socialActions/${restliEncodeUrn(shareUrn)}/comments`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "X-Restli-Protocol-Version": "2.0.0"
        },
        body: JSON.stringify({
          actor,
          object: shareUrn,
          message: { text }
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "comment");
      }

      const commentId =
        response.headers.get("x-restli-id") ?? response.headers.get("X-RestLi-Id") ?? undefined;

      return {
        ok: true,
        platformPostId: commentId,
        requestPayloadRedacted,
        responsePayloadRedacted: JSON.stringify({ status: "success", comment_id: commentId ?? null })
      };
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      return {
        ok: false,
        errorCode: err.code ?? "LINKEDIN_COMMENT_FAILED",
        errorMessage:
          err.message ??
          "LinkedIn comment failed. Comment/like may require product access beyond Share on LinkedIn publish.",
        requestPayloadRedacted
      };
    }
  }

  async likeShare(
    token: string,
    input: { shareUrn: string; actorPersonUrn: string }
  ): Promise<LinkedInEngageResult> {
    const shareUrn = normalizeLinkedInShareUrn(input.shareUrn);
    const actor = personUrnFromAccountId(input.actorPersonUrn);
    const requestPayloadRedacted = JSON.stringify({ share_urn: shareUrn, reaction: "like" });

    try {
      const url = `https://api.linkedin.com/v2/socialActions/${restliEncodeUrn(shareUrn)}/likes`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "X-Restli-Protocol-Version": "2.0.0"
        },
        body: JSON.stringify({
          actor,
          object: shareUrn
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw mapHttpError(response.status, errorText, "like");
      }

      const likeId =
        response.headers.get("x-restli-id") ?? response.headers.get("X-RestLi-Id") ?? undefined;

      return {
        ok: true,
        platformPostId: likeId ?? shareUrn,
        requestPayloadRedacted,
        responsePayloadRedacted: JSON.stringify({ status: "success", like_id: likeId ?? null })
      };
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      return {
        ok: false,
        errorCode: err.code ?? "LINKEDIN_LIKE_FAILED",
        errorMessage:
          err.message ??
          "LinkedIn like failed. Comment/like may require product access beyond Share on LinkedIn publish.",
        requestPayloadRedacted
      };
    }
  }

  async getPostStatus(platformPostId: string, _token: string): Promise<PostStatusResult> {
    return {
      status: "failed",
      platformPostId,
      lastError:
        "Live LinkedIn post status is not available without restricted r_member_social. Use local publish_logs."
    };
  }
}
