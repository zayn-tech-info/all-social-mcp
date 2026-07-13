import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { getAnalyticsTool } from "../apps/mcp-server/src/tools/service.ts";

const platformPostId = process.env.SMOKE_POST_ID?.trim();
const scope = platformPostId ? "both" : "profile";
const context = createToolContext();
try {
  console.log(
    JSON.stringify(
      await getAnalyticsTool(context, {
        platformPostId,
        scope
      }),
      null,
      2
    )
  );
} finally {
  context.close();
}
