import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { createDb, users, type SocialMcpDatabase } from "@socialmcp/database";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerAuthRoutes } from "./auth.js";

function applyMigrations(sqlite: { exec: (sql: string) => void }): void {
  for (const migration of [
    "../../../../packages/database/drizzle/0000_opposite_doctor_doom.sql",
    "../../../../packages/database/drizzle/0001_past_meggan.sql",
    "../../../../packages/database/drizzle/0002_scheduled_original_publish.sql",
    "../../../../packages/database/drizzle/0003_crazy_caretaker.sql",
    "../../../../packages/database/drizzle/0004_multi_tenant_identity.sql"
  ]) {
    sqlite.exec(readFileSync(new URL(migration, import.meta.url), "utf8"));
  }
}

describe("auth routes", () => {
  const previousMode = process.env.SOCIALMCP_MODE;
  const previousSecret = process.env.JWT_SECRET;
  let database: SocialMcpDatabase;
  let app: Hono;

  beforeEach(() => {
    process.env.SOCIALMCP_MODE = "local";
    process.env.JWT_SECRET = "auth-route-test-secret";
    database = createDb(":memory:");
    applyMigrations(database.sqlite);
    app = new Hono();
    registerAuthRoutes(app, database);
  });

  afterEach(() => {
    database.close();
    if (previousMode === undefined) {
      delete process.env.SOCIALMCP_MODE;
    } else {
      process.env.SOCIALMCP_MODE = previousMode;
    }
    if (previousSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousSecret;
    }
  });

  // covers: AC-1, AC-6
  it("issues a local dev token for a requested user id", async () => {
    const response = await app.request("/auth/dev-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "auth_user_a" })
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, userId: "auth_user_a" });
    expect(typeof body.token).toBe("string");
  });

  // covers: AC-1
  it("returns the current user from a Bearer token", async () => {
    const issued = await app.request("/auth/dev-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "auth_user_me" })
    });
    const { token } = await issued.json();

    const me = await app.request("/auth/me", {
      headers: { authorization: `Bearer ${token}` }
    });
    const body = await me.json();

    expect(me.status).toBe(200);
    expect(body).toEqual({ ok: true, userId: "auth_user_me", status: "active" });
  });

  // covers: AC-6
  it("forbids dev-token outside local mode", async () => {
    process.env.SOCIALMCP_MODE = "production";
    const response = await app.request("/auth/dev-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body).toEqual({ ok: false, error: "DEV_TOKEN_FORBIDDEN" });
  });

  // covers: AC-6
  it("has no product signup route", async () => {
    const response = await app.request("/auth/signup", { method: "POST" });
    expect(response.status).toBe(404);
  });

  // covers: AC-1
  it("rejects /auth/me without a Bearer token", async () => {
    const response = await app.request("/auth/me");
    const body = await response.json();
    expect(response.status).toBe(401);
    expect(body).toEqual({ ok: false, error: "UNAUTHORIZED" });
  });

  // covers: AC-7
  it("refuses a dev token for a disabled user", async () => {
    await database.db.insert(users).values({
      id: "disabled_auth_user",
      status: "disabled"
    });

    const response = await app.request("/auth/dev-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "disabled_auth_user" })
    });
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body).toEqual({ ok: false, error: "USER_DISABLED" });
  });
});
