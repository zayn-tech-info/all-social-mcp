import { Hono } from "hono";
import { createDb } from "@socialmcp/database";
import { registerOAuthRoutes } from "./routes/oauth.js";

export const app = new Hono();
export const db = createDb();

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "socialmcp-api",
    mode: process.env.SOCIALMCP_MODE ?? "local",
    scaffoldOnly: true
  })
);

registerOAuthRoutes(app, db);

