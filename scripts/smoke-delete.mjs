import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { deletePostTool } from "../apps/mcp-server/src/tools/service.ts";

const platformPostId = process.env.SMOKE_POST_ID?.trim();
if (!platformPostId) {
  console.error("Set SMOKE_POST_ID to a TEST post id only.");
  process.exit(1);
}

const confirm = process.env.SMOKE_CONFIRM === "1";
const context = createToolContext();
try {
  console.log(
    JSON.stringify(
      await deletePostTool(context, {
        platformPostId,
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
