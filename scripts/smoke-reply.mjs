import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { replyToCommentTool } from "../apps/mcp-server/src/tools/service.ts";

const platformPostId = process.env.SMOKE_POST_ID?.trim();
if (!platformPostId) {
  console.error("Set SMOKE_POST_ID to the reply target media id.");
  process.exit(1);
}

const confirm = process.env.SMOKE_CONFIRM === "1";
const text = process.env.SMOKE_TEXT?.trim() || "SocialMCP smoke reply";
const context = createToolContext();
try {
  console.log(
    JSON.stringify(
      await replyToCommentTool(context, {
        platformPostId,
        text,
        dryRun: !confirm,
        confirm
      }),
      null,
      2
    )
  );
} finally {
  context.close();
}
