import { createSocialMcpHttpServer } from "./http-server.js";

const rawPort = process.env.MCP_HTTP_PORT ?? "3334";
const port = Number.parseInt(rawPort, 10);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("MCP_HTTP_PORT must be an integer from 1 to 65535.");
}

const server = createSocialMcpHttpServer({
  onError: (error) => {
    console.error("[socialmcp:mcp-http] request failed", error);
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[socialmcp:mcp-http] listening at http://127.0.0.1:${port}/mcp`);
});

function shutdown(): void {
  server.close((error) => {
    if (error) {
      console.error("[socialmcp:mcp-http] shutdown failed", error);
      process.exitCode = 1;
    }
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
