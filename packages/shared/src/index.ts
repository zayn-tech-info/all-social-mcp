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
    "Management MCP tools: list_posts, get_post, fetch_comments, reply_to_comment, hide_comment, delete_post, get_analytics, get_platform_limits.",
    "High-impact tools (reply/hide/delete) require dryRun: true or confirm: true.",
    "OAuth includes threads_manage_mentions; dedicated list_mentions tool not shipped yet."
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
  supportsComments: false,
  supportsReplies: false,
  supportsDelete: false,
  requiresPublicMediaUrl: true,
  maxTextLength: 3000,
  maxMediaItems: 1,
  notes: [
    "Available: personal publish via Share on LinkedIn (ugcPosts) + OpenID Connect.",
    "OAuth scopes (space-delimited): openid profile email w_member_social.",
    "MCP tools: connect_account, validate_post, publish_now, schedule_post; get_post_status from local logs.",
    "Media: one public HTTPS image or video → registerUpload + binary PUT + ugcPosts (caption required).",
    "No list/read/management (r_member_social is restricted).",
    "Company Pages are out of scope for this connector.",
    "Scheduling via SocialMCP worker (not LinkedIn native).",
    "Share on LinkedIn rate limit: 150 member requests / day.",
    "See docs/platform-setup/linkedin.md and docs/plans/linkedin_personal_phase_7.md."
  ]
};

export const instagramCapability: PlatformCapability = {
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
  maxTextLength: 2200,
  maxMediaItems: 1,
  notes: [
    "Requires Instagram Business or Creator account linked to a Facebook Page.",
    "OAuth: Facebook Login on the same Meta app as Threads (business_management required for many Pages).",
    "v1: single JPEG image + caption via Graph API container publish.",
    "Media must be a public HTTPS URL.",
    "Scheduling via SocialMCP worker.",
    "See docs/platform-setup/instagram.md."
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
