import type { Hono } from "hono";

function mcpUpstreamUrl(): string {
  const raw = process.env.MCP_HTTP_PORT ?? "3334";
  const port = Number.parseInt(raw, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return "http://127.0.0.1:3334/mcp";
  }
  return `http://127.0.0.1:${port}/mcp`;
}

/**
 * Public POST /mcp → loopback Streamable HTTP MCP (started by start-fly.sh).
 * Keeps auth (Bearer JWT) end-to-end; product SaaS never hits loopback directly.
 */
export function registerMcpProxyRoutes(app: Hono): void {
  app.all("/mcp", async (c) => {
    if (c.req.method !== "POST") {
      return c.json(
        {
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method not allowed." },
          id: null
        },
        405
      );
    }

    const body = await c.req.arrayBuffer();
    const headers = new Headers();
    const authorization = c.req.header("authorization");
    if (authorization) {
      headers.set("authorization", authorization);
    }
    const contentType = c.req.header("content-type");
    if (contentType) {
      headers.set("content-type", contentType);
    } else {
      headers.set("content-type", "application/json");
    }
    const accept = c.req.header("accept");
    if (accept) {
      headers.set("accept", accept);
    }

    let upstream: Response;
    try {
      upstream = await fetch(mcpUpstreamUrl(), {
        method: "POST",
        headers,
        body: body.byteLength > 0 ? body : undefined
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "MCP upstream unreachable";
      return c.json(
        {
          jsonrpc: "2.0",
          error: { code: -32001, message: `MCP unavailable: ${message}` },
          id: null
        },
        502
      );
    }

    const responseBody = await upstream.arrayBuffer();
    const responseHeaders = new Headers();
    const upstreamContentType = upstream.headers.get("content-type");
    if (upstreamContentType) {
      responseHeaders.set("content-type", upstreamContentType);
    }

    return new Response(responseBody, {
      status: upstream.status,
      headers: responseHeaders
    });
  });
}
