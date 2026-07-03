import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { platformCapabilities, platforms } from "@socialmcp/shared";
import { z } from "zod";

const server = new McpServer({
  name: "socialmcp",
  version: "0.0.0"
});

server.tool(
  "list_platforms",
  "List planned SocialMCP platforms and scaffolded capability placeholders. Does not contact any social platform.",
  {},
  async () => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            platforms,
            capabilities: platformCapabilities
          },
          null,
          2
        )
      }
    ]
  })
);

server.tool(
  "validate_post",
  "Validate the basic SocialMCP input shape only. Platform-specific validation is not implemented in MVP 0.",
  {
    platforms: z.array(z.enum(platforms)).min(1),
    text: z.string().optional(),
    link: z.string().url().optional(),
    mediaAssetIds: z.array(z.string()).optional(),
    dryRun: z.boolean().optional(),
    confirm: z.boolean().optional()
  },
  async (input) => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            valid: true,
            scaffoldOnly: true,
            message: "Basic input shape is valid. Platform-specific validation will be added in a later phase.",
            platforms: input.platforms
          },
          null,
          2
        )
      }
    ]
  })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  console.error("[socialmcp:mcp-server] failed to start", error);
  process.exitCode = 1;
});

