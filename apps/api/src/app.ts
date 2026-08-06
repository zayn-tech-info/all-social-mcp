import { Hono } from "hono";
import { createDb } from "@socialmcp/database";
import { registerOAuthRoutes } from "./routes/oauth.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerThreadsWebhookRoutes } from "./routes/webhooks-threads.js";
import { registerInstagramWebhookRoutes } from "./routes/webhooks-instagram.js";
import { registerMcpProxyRoutes } from "./routes/mcp-proxy.js";

export const app = new Hono();
export const db = createDb();

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "socialmcp-api",
    mode: process.env.SOCIALMCP_MODE ?? "local",
    scaffoldOnly: false
  })
);

registerAuthRoutes(app, db);
registerOAuthRoutes(app, db);
registerThreadsWebhookRoutes(app, db);
registerInstagramWebhookRoutes(app, db);
registerMcpProxyRoutes(app);
