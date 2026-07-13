import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { getPostTool } from "../apps/mcp-server/src/tools/service.ts";

const platformPostId = process.env.SMOKE_POST_ID?.trim();
if (!platformPostId) {
  console.error("Set SMOKE_POST_ID to a Threads media id from list_posts.");
  process.exit(1);
}

const context = createToolContext();
try {
  console.log(JSON.stringify(await getPostTool(context, { platformPostId }), null, 2));
} finally {
  context.close();
}
