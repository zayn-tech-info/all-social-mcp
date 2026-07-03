import { Hono } from "hono";

export const app = new Hono();

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "socialmcp-api",
    mode: process.env.SOCIALMCP_MODE ?? "local",
    scaffoldOnly: true
  })
);

