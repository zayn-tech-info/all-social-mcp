import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { fetchCommentsTool } from "../apps/mcp-server/src/tools/service.ts";

const platformPostId = process.env.SMOKE_POST_ID?.trim();
if (!platformPostId) {
  console.error("Set SMOKE_POST_ID to a Threads media id from list_posts.");
  process.exit(1);
}

const mode = process.env.SMOKE_MODE === "conversation" ? "conversation" : "replies";
const context = createToolContext();
try {
  console.log(JSON.stringify(await fetchCommentsTool(context, { platformPostId, mode }), null, 2));
} finally {
  context.close();
}
