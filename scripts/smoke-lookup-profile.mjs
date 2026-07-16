import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { lookupThreadsProfileTool } from "../apps/mcp-server/src/tools/service.ts";

const context = createToolContext();
try {
  const result = await lookupThreadsProfileTool(context, { username: "threads" });
  console.log(JSON.stringify(result, null, 2));
} finally {
  context.close();
}
