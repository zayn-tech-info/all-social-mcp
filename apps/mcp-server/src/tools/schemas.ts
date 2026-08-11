import { contentTypes, platforms } from "@socialmcp/shared";
import { z } from "zod";

const platformSchema = z.enum(platforms);
const contentTypeSchema = z.enum(contentTypes);

export const listPlatformsSchema = {};

export const connectAccountSchema = {
  platform: platformSchema
};

export const listConnectedAccountsSchema = {
  platform: platformSchema.optional()
};

export const unifiedPostInputSchema = z.object({
  platforms: z.array(platformSchema).min(1, "At least one platform is required."),
  title: z.string().trim().min(1).max(160).optional(),
  text: z.string().optional(),
  link: z.string().url().optional(),
  mediaAssetIds: z.array(z.string().trim().min(1)).optional(),
  contentType: contentTypeSchema.optional(),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  idempotencyKey: z.string().trim().min(16).max(160).optional(),
  connectedAccountId: z.string().trim().min(1).optional(),
  connectedAccountIds: z.record(z.string().trim().min(1)).optional(),
  options: z.record(z.unknown()).optional()
});

export const validatePostSchema = unifiedPostInputSchema.shape;

export const createDraftSchema = unifiedPostInputSchema.shape;

export const schedulePostInputSchema = unifiedPostInputSchema.extend({
  scheduledAt: z.string().min(1),
  timezone: z.string().trim().min(1).optional(),
  connectedAccountId: z.string().trim().min(1).optional(),
  idempotencyKey: z.string().trim().min(1).optional()
});

export const schedulePostSchema = schedulePostInputSchema.shape;

export const publishNowSchema = unifiedPostInputSchema.shape;

export const getScheduledPostsSchema = {
  platform: platformSchema.optional(),
  status: z.enum(["scheduled", "cancelled", "published", "failed"]).optional()
};

export const cancelScheduledPostSchema = {
  scheduledPostId: z.string().trim().min(1),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional()
};

export const rescheduleScheduledPostSchema = {
  scheduledPostId: z.string().trim().min(1),
  publishAt: z.string().trim().min(1),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional()
};

export const updateScheduledPostContentSchema = {
  scheduledPostId: z.string().trim().min(1),
  text: z.string().optional(),
  // Match get_scheduled_posts filtering — prefer https: prefix over strict URL()
  // so signed CDN URLs with unusual query encoding still validate.
  mediaUrls: z
    .array(z.string().refine((value) => value.startsWith("https://"), {
      message: "mediaUrls must be https URLs",
    }))
    .optional(),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional()
};

export const getPostStatusSchema = {
  postId: z.string().trim().min(1).optional(),
  scheduledPostId: z.string().trim().min(1).optional()
};

const threadsPlatformOptional = z.literal("threads").optional();
const metaManagementPlatformOptional = z.enum(["threads", "instagram"]).optional();
const engagePlatformOptional = z.enum(["threads", "linkedin_personal", "instagram"]).optional();
const connectedAccountIdOptional = z.string().trim().min(1).optional();

export const listPostsSchema = {
  platform: metaManagementPlatformOptional,
  limit: z.number().int().positive().max(100).optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const getPostSchema = {
  platform: metaManagementPlatformOptional,
  platformPostId: z.string().trim().min(1),
  connectedAccountId: connectedAccountIdOptional
};

export const fetchCommentsSchema = {
  platform: metaManagementPlatformOptional,
  platformPostId: z.string().trim().min(1),
  mode: z.enum(["replies", "conversation"]).optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const replyToCommentSchema = {
  platform: engagePlatformOptional,
  platformPostId: z.string().trim().min(1),
  text: z.string().min(1),
  mediaUrls: z.array(z.string().url()).optional(),
  options: z.record(z.unknown()).optional(),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const reactToPostSchema = {
  platform: z.literal("linkedin_personal").optional(),
  platformPostId: z.string().trim().min(1),
  reaction: z.literal("like").optional(),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const hideCommentSchema = {
  platform: metaManagementPlatformOptional,
  replyId: z.string().trim().min(1),
  hide: z.boolean(),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const deletePostSchema = {
  platform: metaManagementPlatformOptional,
  platformPostId: z.string().trim().min(1),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const getAnalyticsSchema = {
  platform: metaManagementPlatformOptional,
  platformPostId: z.string().trim().min(1).optional(),
  scope: z.enum(["post", "profile", "both"]).optional(),
  metrics: z
    .array(z.string().trim().min(1))
    .optional()
    .describe(
      "Override default metrics. Threads post: views, likes, replies, reposts, quotes, shares. Instagram media: impressions, reach, likes, comments, saved, shares."
    ),
  connectedAccountId: connectedAccountIdOptional
};

export const getPlatformLimitsSchema = {
  platform: metaManagementPlatformOptional,
  connectedAccountId: connectedAccountIdOptional
};

export const listMentionsSchema = {
  platform: threadsPlatformOptional,
  limit: z.number().int().positive().max(100).optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const fetchPendingRepliesSchema = {
  platform: threadsPlatformOptional,
  platformPostId: z.string().trim().min(1),
  approvalStatus: z.enum(["pending", "ignored"]).optional(),
  reverse: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const moderateReplySchema = {
  platform: threadsPlatformOptional,
  replyId: z.string().trim().min(1),
  action: z.enum(["approve", "ignore"]),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const lookupThreadsProfileSchema = {
  platform: threadsPlatformOptional,
  username: z.string().trim().min(1),
  connectedAccountId: connectedAccountIdOptional
};

export const listPublicProfilePostsSchema = {
  platform: threadsPlatformOptional,
  username: z.string().trim().min(1),
  limit: z.number().int().positive().max(100).optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const searchThreadsSchema = {
  platform: threadsPlatformOptional,
  q: z.string().trim().min(1),
  searchMode: z.enum(["KEYWORD", "TAG"]).optional(),
  authorUsername: z.string().trim().min(1).optional(),
  limit: z.number().int().positive().max(100).optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const embedThreadsPostSchema = {
  platform: threadsPlatformOptional,
  postUrl: z.string().url()
};

export const buildThreadsComposeIntentSchema = {
  platform: threadsPlatformOptional,
  text: z.string().optional(),
  topicTag: z.string().trim().min(1).optional(),
  replyControl: z.string().trim().min(1).optional(),
  replyToUrl: z.string().url().optional()
};

export type UnifiedPostInput = z.infer<typeof unifiedPostInputSchema>;
export type SchedulePostInput = z.infer<typeof schedulePostInputSchema>;
export type ListPostsInput = {
  platform?: "threads" | "instagram";
  limit?: number;
  connectedAccountId?: string;
};
export type GetPostInput = {
  platform?: "threads" | "instagram";
  platformPostId: string;
  connectedAccountId?: string;
};
export type FetchCommentsInput = {
  platform?: "threads" | "instagram";
  platformPostId: string;
  mode?: "replies" | "conversation";
  connectedAccountId?: string;
};
export type ReplyToCommentInput = {
  platform?: "threads" | "linkedin_personal" | "instagram";
  platformPostId: string;
  text: string;
  mediaUrls?: string[];
  options?: Record<string, unknown>;
  dryRun?: boolean;
  confirm?: boolean;
  connectedAccountId?: string;
};
export type ReactToPostInput = {
  platform?: "linkedin_personal";
  platformPostId: string;
  reaction?: "like";
  dryRun?: boolean;
  confirm?: boolean;
  connectedAccountId?: string;
};
export type HideCommentInput = {
  platform?: "threads" | "instagram";
  replyId: string;
  hide: boolean;
  dryRun?: boolean;
  confirm?: boolean;
  connectedAccountId?: string;
};
export type DeletePostInput = {
  platform?: "threads" | "instagram";
  platformPostId: string;
  dryRun?: boolean;
  confirm?: boolean;
  connectedAccountId?: string;
};
export type GetAnalyticsInput = {
  platform?: "threads" | "instagram";
  platformPostId?: string;
  scope?: "post" | "profile" | "both";
  metrics?: string[];
  connectedAccountId?: string;
};
export type GetPlatformLimitsInput = {
  platform?: "threads" | "instagram";
  connectedAccountId?: string;
};
export type ListMentionsInput = {
  platform?: "threads";
  limit?: number;
  connectedAccountId?: string;
};
export type FetchPendingRepliesInput = {
  platform?: "threads";
  platformPostId: string;
  approvalStatus?: "pending" | "ignored";
  reverse?: boolean;
  connectedAccountId?: string;
};
export type ModerateReplyInput = {
  platform?: "threads";
  replyId: string;
  action: "approve" | "ignore";
  dryRun?: boolean;
  confirm?: boolean;
  connectedAccountId?: string;
};
export type LookupThreadsProfileInput = {
  platform?: "threads";
  username: string;
  connectedAccountId?: string;
};
export type ListPublicProfilePostsInput = {
  platform?: "threads";
  username: string;
  limit?: number;
  connectedAccountId?: string;
};
export type SearchThreadsInput = {
  platform?: "threads";
  q: string;
  searchMode?: "KEYWORD" | "TAG";
  authorUsername?: string;
  limit?: number;
  connectedAccountId?: string;
};
export type EmbedThreadsPostInput = {
  platform?: "threads";
  postUrl: string;
};
export type BuildThreadsComposeIntentInput = {
  platform?: "threads";
  text?: string;
  topicTag?: string;
  replyControl?: string;
  replyToUrl?: string;
};
