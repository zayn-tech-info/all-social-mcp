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

export const platformCapabilities: PlatformCapability[] = platforms.map((platform) => ({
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
}));

