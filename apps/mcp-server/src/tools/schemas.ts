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

export const getPostStatusSchema = {
  postId: z.string().trim().min(1).optional(),
  scheduledPostId: z.string().trim().min(1).optional()
};

const threadsPlatformOptional = z.literal("threads").optional();
const connectedAccountIdOptional = z.string().trim().min(1).optional();

export const listPostsSchema = {
  platform: threadsPlatformOptional,
  limit: z.number().int().positive().max(100).optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const getPostSchema = {
  platform: threadsPlatformOptional,
  platformPostId: z.string().trim().min(1),
  connectedAccountId: connectedAccountIdOptional
};

export const fetchCommentsSchema = {
  platform: threadsPlatformOptional,
  platformPostId: z.string().trim().min(1),
  mode: z.enum(["replies", "conversation"]).optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const replyToCommentSchema = {
  platform: threadsPlatformOptional,
  platformPostId: z.string().trim().min(1),
  text: z.string().min(1),
  mediaUrls: z.array(z.string().url()).optional(),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const hideCommentSchema = {
  platform: threadsPlatformOptional,
  replyId: z.string().trim().min(1),
  hide: z.boolean(),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const deletePostSchema = {
  platform: threadsPlatformOptional,
  platformPostId: z.string().trim().min(1),
  dryRun: z.boolean().optional(),
  confirm: z.boolean().optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const getAnalyticsSchema = {
  platform: threadsPlatformOptional,
  platformPostId: z.string().trim().min(1).optional(),
  scope: z.enum(["post", "profile", "both"]).optional(),
  metrics: z.array(z.string().trim().min(1)).optional(),
  connectedAccountId: connectedAccountIdOptional
};

export const getPlatformLimitsSchema = {
  platform: threadsPlatformOptional,
  connectedAccountId: connectedAccountIdOptional
};

export type UnifiedPostInput = z.infer<typeof unifiedPostInputSchema>;
export type SchedulePostInput = z.infer<typeof schedulePostInputSchema>;
export type ListPostsInput = {
  platform?: "threads";
  limit?: number;
  connectedAccountId?: string;
};
export type GetPostInput = {
  platform?: "threads";
  platformPostId: string;
  connectedAccountId?: string;
};
export type FetchCommentsInput = {
  platform?: "threads";
  platformPostId: string;
  mode?: "replies" | "conversation";
  connectedAccountId?: string;
};
export type ReplyToCommentInput = {
  platform?: "threads";
  platformPostId: string;
  text: string;
  mediaUrls?: string[];
  dryRun?: boolean;
  confirm?: boolean;
  connectedAccountId?: string;
};
export type HideCommentInput = {
  platform?: "threads";
  replyId: string;
  hide: boolean;
  dryRun?: boolean;
  confirm?: boolean;
  connectedAccountId?: string;
};
export type DeletePostInput = {
  platform?: "threads";
  platformPostId: string;
  dryRun?: boolean;
  confirm?: boolean;
  connectedAccountId?: string;
};
export type GetAnalyticsInput = {
  platform?: "threads";
  platformPostId?: string;
  scope?: "post" | "profile" | "both";
  metrics?: string[];
  connectedAccountId?: string;
};
export type GetPlatformLimitsInput = {
  platform?: "threads";
  connectedAccountId?: string;
};
