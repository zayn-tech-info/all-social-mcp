export const platforms = [
  "threads",
  "linkedin_personal",
  "instagram",
  "facebook_pages",
  "discord",
  "tiktok",
  "x",
  "reddit"
] as const;

export type Platform = (typeof platforms)[number];

export const contentTypes = [
  "text",
  "link",
  "image",
  "carousel",
  "short_video",
  "long_video",
  "document",
  "discord_embed",
  "reddit_text",
  "reddit_link"
] as const;

export type ContentType = (typeof contentTypes)[number];

export interface SocialPostInput {
  platforms: Platform[];
  text?: string;
  link?: string;
  mediaAssetIds?: string[];
  contentType?: ContentType;
  scheduledAt?: string;
  timezone?: string;
  dryRun?: boolean;
  confirm?: boolean;
  idempotencyKey?: string;
  options?: Record<string, unknown>;
}

export interface PlatformCapability {
  platform: Platform;
  status: "planned" | "scaffolded" | "available";
  supportsText: boolean;
  supportsLinks: boolean;
  supportsImages: boolean;
  supportsCarousel: boolean;
  supportsShortVideo: boolean;
  supportsLongVideo: boolean;
  supportsSchedulingNatively: boolean;
  supportsAnalytics: boolean;
  supportsComments: boolean;
  supportsReplies: boolean;
  supportsDelete: boolean;
  requiresPublicMediaUrl: boolean;
  maxTextLength?: number;
  maxMediaItems?: number;
  notes: string[];
}

const plannedCapability = (platform: Platform): PlatformCapability => ({
  platform,
  status: "planned",
  supportsText: false,
  supportsLinks: false,
  supportsImages: false,
  supportsCarousel: false,
  supportsShortVideo: false,
  supportsLongVideo: false,
  supportsSchedulingNatively: false,
  supportsAnalytics: false,
  supportsComments: false,
  supportsReplies: false,
  supportsDelete: false,
  requiresPublicMediaUrl: false,
  notes: ["Capability details must be verified from official docs before implementation."]
});

export const threadsCapability: PlatformCapability = {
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
    "Links are appended to post text for TEXT containers.",
    "Rate limit: 250 API-published posts per 24-hour moving window; replies 1000/24h; deletes 100/24h.",
    "Scheduling is handled by the local SocialMCP worker (not Threads native scheduling).",
    "Management MCP tools: list_posts, get_post, fetch_comments, reply_to_comment, hide_comment, delete_post, get_analytics, get_platform_limits, list_mentions, fetch_pending_replies, moderate_reply, lookup_threads_profile, list_public_profile_posts, search_threads, embed_threads_post, build_threads_compose_intent.",
    "Publish options: topicTag, replyControl, enableReplyApprovals, supplementalText (or textAttachment object).",
    "High-impact tools (reply/hide/delete/moderate_reply) require dryRun: true or confirm: true.",
    "OAuth includes threads_profile_discovery and threads_keyword_search; reconnect after scope changes.",
    "Webhooks: POST /webhooks/threads stores replies/mentions/publish/delete events for the worker."
  ]
};

export const linkedinPersonalCapability: PlatformCapability = {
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
  maxTextLength: 3000,
  maxMediaItems: 1,
  notes: [
    "Self-serve Share on LinkedIn + OpenID Connect only (not Community Management / partner APIs).",
    "OAuth scopes (space-delimited): openid profile email w_member_social.",
    "Publish: connect_account, validate_post, publish_now, schedule_post; options.visibility PUBLIC|CONNECTIONS; articleTitle/articleDescription; mediaTitle/mediaDescription.",
    "Engage: reply_to_comment (comment), react_to_post (like).",
    "get_post_status is local publish_logs only (r_member_social restricted).",
    "No list/read/delete/insights/webhooks/Company Pages on self-serve.",
    "Media: one public HTTPS image or video → registerUpload + binary PUT + ugcPosts (caption required).",
    "Scheduling via SocialMCP worker (not LinkedIn native).",
    "Share on LinkedIn rate limit: 150 member requests / day.",
    "See docs/platform-setup/linkedin.md and docs/specs/0003-linkedin-self-serve-surface.md."
  ]
};

export const instagramCapability: PlatformCapability = {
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
  maxTextLength: 2200,
  maxMediaItems: 10,
  notes: [
    "Requires Instagram Business or Creator account linked to a Facebook Page.",
    "OAuth: Facebook Login on Instagram Meta app (META_*; separate from THREADS_*).",
    "Scopes include content publish, manage comments, manage insights, pages, business_management.",
    "Publish: IMAGE, VIDEO, REELS, CAROUSEL (≤10), STORIES (options.instagramProduct=STORIES).",
    "Management: list/get media, comments, reply/hide/delete, insights, content_publishing_limit.",
    "Webhooks: GET/POST /webhooks/instagram (INSTAGRAM_WEBHOOK_VERIFY_TOKEN).",
    "Media must be public HTTPS URLs. Scheduling via SocialMCP worker.",
    "Not in scope: DMs, shopping, Facebook Pages publisher.",
    "See docs/platform-setup/instagram.md and docs/specs/0004-instagram-full-graph.md."
  ]
};

export const platformCapabilities: PlatformCapability[] = platforms.map((platform) => {
  if (platform === "threads") {
    return threadsCapability;
  }
  if (platform === "linkedin_personal") {
    return linkedinPersonalCapability;
  }
  if (platform === "instagram") {
    return instagramCapability;
  }
  return plannedCapability(platform);
});

export * from "./jwt.js";
