import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createToolContext } from "./lib/context.js";
import { registerSocialMcpTools } from "./tools/register.js";

const server = new McpServer({
  name: "socialmcp",
  version: "0.0.0"
});

const context = createToolContext();
registerSocialMcpTools(server, context);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  console.error("[socialmcp:mcp-server] failed to start", error);
  context.close();
  process.exitCode = 1;
});
