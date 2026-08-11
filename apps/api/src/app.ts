import { Hono } from "hono";
import { readFileSync } from "node:fs";
import { createDb } from "@socialmcp/database";
import { registerOAuthRoutes } from "./routes/oauth.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerThreadsWebhookRoutes } from "./routes/webhooks-threads.js";
import { registerInstagramWebhookRoutes } from "./routes/webhooks-instagram.js";
import { registerMcpProxyRoutes } from "./routes/mcp-proxy.js";

export const app = new Hono();
export const db = createDb();

const WORKER_HEARTBEAT_PATH =
  process.env.SOCIALMCP_WORKER_HEARTBEAT_PATH?.trim() ||
  "/tmp/socialmcp-worker-heartbeat";
const WORKER_STALE_MS = Number.parseInt(
  process.env.SOCIALMCP_WORKER_STALE_MS ?? "45000",
  10
);

function readWorkerHeartbeatAgeMs(): number | null {
  try {
    const raw = readFileSync(WORKER_HEARTBEAT_PATH, "utf8").trim();
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return null;
    return Date.now() - ts;
  } catch {
    return null;
  }
}

app.get("/", (c) =>
  c.json({
    ok: true,
    service: "socialmcp-api",
    health: "/health",
    mcp: "/mcp"
  })
);

app.get("/health", (c) => {
  const ageMs = readWorkerHeartbeatAgeMs();
  const workerOk = ageMs != null && ageMs <= WORKER_STALE_MS;
  const requireWorker =
    process.env.NODE_ENV === "production" ||
    process.env.SOCIALMCP_REQUIRE_WORKER === "1";

  const body = {
    ok: !requireWorker || workerOk,
    service: "socialmcp-api",
    mode: process.env.SOCIALMCP_MODE ?? "local",
    scaffoldOnly: false,
    worker: {
      ok: workerOk,
      heartbeatAgeMs: ageMs,
      staleAfterMs: WORKER_STALE_MS
    }
  };

  return c.json(body, body.ok ? 200 : 503);
});

registerAuthRoutes(app, db);
registerOAuthRoutes(app, db);
registerThreadsWebhookRoutes(app, db);
registerInstagramWebhookRoutes(app, db);
registerMcpProxyRoutes(app);
