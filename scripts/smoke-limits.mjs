import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { getPlatformLimitsTool } from "../apps/mcp-server/src/tools/service.ts";

const context = createToolContext();
try {
  console.log(JSON.stringify(await getPlatformLimitsTool(context, {}), null, 2));
} finally {
  context.close();
}
