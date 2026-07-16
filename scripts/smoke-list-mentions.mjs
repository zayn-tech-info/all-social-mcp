import { createToolContext } from "../apps/mcp-server/src/lib/context.ts";
import { listMentionsTool } from "../apps/mcp-server/src/tools/service.ts";

const context = createToolContext();
try {
  const result = await listMentionsTool(context, { limit: 5 });
  console.log(JSON.stringify(result, null, 2));
} finally {
  context.close();
}
