import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerMcpProxyRoutes } from "./mcp-proxy.js";

describe("mcp proxy routes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects non-POST methods", async () => {
    const app = new Hono();
    registerMcpProxyRoutes(app);
    const response = await app.request("/mcp", { method: "GET" });
    expect(response.status).toBe(405);
  });

  it("forwards POST Authorization and body to loopback MCP", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ jsonrpc: "2.0", result: { ok: true }, id: 1 }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const app = new Hono();
    registerMcpProxyRoutes(app);
    const payload = { jsonrpc: "2.0", method: "initialize", id: 1 };
    const response = await app.request("/mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer test-token",
        "content-type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:3334/mcp");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Headers).get("authorization")).toBe("Bearer test-token");
    const body = await response.json();
    expect(body).toMatchObject({ result: { ok: true } });
  });

  it("returns 502 when upstream is down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      })
    );

    const app = new Hono();
    registerMcpProxyRoutes(app);
    const response = await app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.error.message).toContain("MCP unavailable");
  });
});
