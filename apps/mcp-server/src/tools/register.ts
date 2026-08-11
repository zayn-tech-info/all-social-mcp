import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { jsonResponse } from "../lib/response.js";
import { toSafeToolError } from "../lib/safety.js";
import type { ToolContext } from "../lib/context.js";
import {
  cancelScheduledPostTool,
  rescheduleScheduledPostTool,
  updateScheduledPostContentTool,
  connectAccountTool,
  createDraftTool,
  deletePostTool,
  embedThreadsPostTool,
  fetchCommentsTool,
  fetchPendingRepliesTool,
  getAnalyticsTool,
  getPlatformLimitsTool,
  getPostStatusTool,
  getPostTool,
  getScheduledPostsTool,
  hideCommentTool,
  listConnectedAccountsTool,
  listMentionsTool,
  listPlatformsTool,
  listPostsTool,
  listPublicProfilePostsTool,
  lookupThreadsProfileTool,
  moderateReplyTool,
  publishNowTool,
  reactToPostTool,
  replyToCommentTool,
  schedulePostTool,
  searchThreadsTool,
  validatePostTool,
  buildThreadsComposeIntentTool
} from "./service.js";
import {
  buildThreadsComposeIntentSchema,
  cancelScheduledPostSchema,
  rescheduleScheduledPostSchema,
  updateScheduledPostContentSchema,
  connectAccountSchema,
  createDraftSchema,
  deletePostSchema,
  embedThreadsPostSchema,
  fetchCommentsSchema,
  fetchPendingRepliesSchema,
  getAnalyticsSchema,
  getPlatformLimitsSchema,
  getPostSchema,
  getPostStatusSchema,
  getScheduledPostsSchema,
  hideCommentSchema,
  listConnectedAccountsSchema,
  listMentionsSchema,
  listPlatformsSchema,
  listPostsSchema,
  listPublicProfilePostsSchema,
  lookupThreadsProfileSchema,
  moderateReplySchema,
  publishNowSchema,
  reactToPostSchema,
  replyToCommentSchema,
  schedulePostSchema,
  searchThreadsSchema,
  validatePostSchema
} from "./schemas.js";
import type {
  BuildThreadsComposeIntentInput,
  DeletePostInput,
  EmbedThreadsPostInput,
  FetchCommentsInput,
  FetchPendingRepliesInput,
  GetAnalyticsInput,
  GetPlatformLimitsInput,
  GetPostInput,
  HideCommentInput,
  ListMentionsInput,
  ListPostsInput,
  ListPublicProfilePostsInput,
  LookupThreadsProfileInput,
  ModerateReplyInput,
  ReactToPostInput,
  ReplyToCommentInput,
  SchedulePostInput,
  SearchThreadsInput,
  UnifiedPostInput
} from "./schemas.js";

type ToolHandler<TInput> = (input: TInput) => Promise<unknown>;

export function registerSocialMcpTools(server: McpServer, context: ToolContext): void {
  registerTool(server, "list_platforms", "List SocialMCP platforms and capability maps (Threads is available).", listPlatformsSchema, () =>
    listPlatformsTool()
  );

  registerTool(
    server,
    "connect_account",
    "Start platform OAuth. Threads and LinkedIn Personal return real authorize URLs. Other platforms remain scaffolded.",
    connectAccountSchema,
    (input) => connectAccountTool(context, input as { platform: Parameters<typeof connectAccountTool>[1]["platform"] })
  );

  registerTool(
    server,
    "list_connected_accounts",
    "List locally connected account metadata. Encrypted token columns are never returned.",
    listConnectedAccountsSchema,
    (input) => listConnectedAccountsTool(context, input as Parameters<typeof listConnectedAccountsTool>[1])
  );

  registerTool(
    server,
    "validate_post",
    "Validate unified post input for available platforms (Threads text/media HTTPS; LinkedIn text/link/one HTTPS image or video).",
    validatePostSchema,
    (input) => validatePostTool(context, input as UnifiedPostInput)
  );

  registerTool(
    server,
    "create_draft",
    "Create a local draft post and platform variants. Does not call external platform APIs.",
    createDraftSchema,
    (input) => createDraftTool(context, input as UnifiedPostInput)
  );

  registerTool(
    server,
    "schedule_post",
    "Validate and enqueue local scheduled posts for the worker. Requires dryRun: true or confirm: true.",
    schedulePostSchema,
    (input) => schedulePostTool(context, input as SchedulePostInput)
  );

  registerTool(
    server,
    "publish_now",
    "Publish immediately. Threads and LinkedIn Personal call the live API when confirm: true. Use dryRun: true for a publish preview.",
    publishNowSchema,
    (input) => publishNowTool(context, input as UnifiedPostInput)
  );

  registerTool(
    server,
    "get_scheduled_posts",
    "List local scheduled post rows.",
    getScheduledPostsSchema,
    (input) => getScheduledPostsTool(context, input as Parameters<typeof getScheduledPostsTool>[1])
  );

  registerTool(
    server,
    "cancel_scheduled_post",
    "Cancel a local scheduled post row. Requires dryRun: true or confirm: true.",
    cancelScheduledPostSchema,
    (input) => cancelScheduledPostTool(context, input as Parameters<typeof cancelScheduledPostTool>[1])
  );

  registerTool(
    server,
    "reschedule_scheduled_post",
    "Move a local scheduled post to a new future publishAt. Requires dryRun: true or confirm: true.",
    rescheduleScheduledPostSchema,
    (input) =>
      rescheduleScheduledPostTool(context, input as Parameters<typeof rescheduleScheduledPostTool>[1])
  );

  registerTool(
    server,
    "update_scheduled_post_content",
    "Update caption and/or media URLs on a local scheduled post (status=scheduled only). Requires dryRun: true or confirm: true.",
    updateScheduledPostContentSchema,
    (input) =>
      updateScheduledPostContentTool(
        context,
        input as Parameters<typeof updateScheduledPostContentTool>[1],
      )
  );

  registerTool(
    server,
    "get_post_status",
    "Return local schedule/log status. Live status is available for Threads when a platformPostId exists; LinkedIn uses local publish_logs only.",
    getPostStatusSchema,
    (input) => getPostStatusTool(context, input as Parameters<typeof getPostStatusTool>[1])
  );

  registerTool(
    server,
    "list_posts",
    "List recent posts for Threads (GET /me/threads) or Instagram (GET /{ig-user-id}/media). Set platform accordingly.",
    listPostsSchema,
    (input) => listPostsTool(context, input as ListPostsInput)
  );

  registerTool(
    server,
    "get_post",
    "Fetch a single Threads or Instagram media item by platform media id.",
    getPostSchema,
    (input) => getPostTool(context, input as GetPostInput)
  );

  registerTool(
    server,
    "fetch_comments",
    "Fetch comments/replies for a Threads post (mode: replies|conversation) or Instagram media comments.",
    fetchCommentsSchema,
    (input) => fetchCommentsTool(context, input as FetchCommentsInput)
  );

  registerTool(
    server,
    "reply_to_comment",
    "Reply/comment on Threads, LinkedIn, or Instagram. Requires dryRun: true or confirm: true.",
    replyToCommentSchema,
    (input) => replyToCommentTool(context, input as ReplyToCommentInput)
  );

  registerTool(
    server,
    "react_to_post",
    "Like a LinkedIn share/ugcPost as the connected member. Requires dryRun: true or confirm: true.",
    reactToPostSchema,
    (input) => reactToPostTool(context, input as ReactToPostInput)
  );

  registerTool(
    server,
    "hide_comment",
    "Hide or unhide a Threads reply or Instagram comment. Requires dryRun: true or confirm: true.",
    hideCommentSchema,
    (input) => hideCommentTool(context, input as HideCommentInput)
  );

  registerTool(
    server,
    "delete_post",
    "Delete a Threads or Instagram media item by platform id. Requires dryRun: true or confirm: true.",
    deletePostSchema,
    (input) => deletePostTool(context, input as DeletePostInput)
  );

  registerTool(
    server,
    "get_analytics",
    "Fetch Threads or Instagram media/account insights (scope: post|profile|both).",
    getAnalyticsSchema,
    (input) => getAnalyticsTool(context, input as GetAnalyticsInput)
  );

  registerTool(
    server,
    "get_platform_limits",
    "Fetch publishing quota usage for Threads or Instagram (content_publishing_limit).",
    getPlatformLimitsSchema,
    (input) => getPlatformLimitsTool(context, input as GetPlatformLimitsInput)
  );

  registerTool(
    server,
    "list_mentions",
    "List Threads posts where the connected user is tagged (GET /me/mentions).",
    listMentionsSchema,
    (input) => listMentionsTool(context, input as ListMentionsInput)
  );

  registerTool(
    server,
    "fetch_pending_replies",
    "Fetch pending or ignored replies awaiting approval on a post with reply approvals enabled.",
    fetchPendingRepliesSchema,
    (input) => fetchPendingRepliesTool(context, input as FetchPendingRepliesInput)
  );

  registerTool(
    server,
    "moderate_reply",
    "Approve or ignore a pending Threads reply. Requires dryRun: true or confirm: true.",
    moderateReplySchema,
    (input) => moderateReplyTool(context, input as ModerateReplyInput)
  );

  registerTool(
    server,
    "lookup_threads_profile",
    "Look up a public Threads profile by username (requires threads_profile_discovery).",
    lookupThreadsProfileSchema,
    (input) => lookupThreadsProfileTool(context, input as LookupThreadsProfileInput)
  );

  registerTool(
    server,
    "list_public_profile_posts",
    "List recent posts from a public Threads profile by username.",
    listPublicProfilePostsSchema,
    (input) => listPublicProfilePostsTool(context, input as ListPublicProfilePostsInput)
  );

  registerTool(
    server,
    "search_threads",
    "Search public Threads posts by keyword or topic tag (requires threads_keyword_search for public results).",
    searchThreadsSchema,
    (input) => searchThreadsTool(context, input as SearchThreadsInput)
  );

  registerTool(
    server,
    "embed_threads_post",
    "Fetch tokenless oEmbed HTML for a public Threads post URL.",
    embedThreadsPostSchema,
    (input) => embedThreadsPostTool(context, input as EmbedThreadsPostInput)
  );

  registerTool(
    server,
    "build_threads_compose_intent",
    "Build a threads.net/intent/post URL for human handoff with optional text, topic tag, and reply control.",
    buildThreadsComposeIntentSchema,
    (input) => buildThreadsComposeIntentTool(context, input as BuildThreadsComposeIntentInput)
  );
}

function registerTool<TInput>(
  server: McpServer,
  name: string,
  description: string,
  schema: Record<string, unknown>,
  handler: ToolHandler<TInput>
): void {
  server.tool(name, description, schema, async (input) => {
    try {
      return jsonResponse(await handler(input as TInput));
    } catch (error) {
      return jsonResponse(toSafeToolError(error));
    }
  });
}
