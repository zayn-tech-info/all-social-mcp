import type { Hono } from "hono";
import { users, type SocialMcpDatabase } from "@socialmcp/database";
import { issueUserJwt, parseBearerAuthorization, verifyUserJwt, JwtError } from "@socialmcp/shared";
import { eq } from "drizzle-orm";

export function registerAuthRoutes(app: Hono, database: SocialMcpDatabase): void {
  app.post("/auth/dev-token", async (c) => {
    if ((process.env.SOCIALMCP_MODE ?? "local") !== "local") {
      return c.json({ ok: false, error: "DEV_TOKEN_FORBIDDEN" }, 403);
    }

    let body: { userId?: string } = {};
    try {
      body = (await c.req.json()) as { userId?: string };
    } catch {
      body = {};
    }

    const userId = (body.userId?.trim() || process.env.SOCIALMCP_USER_ID?.trim() || "user_local_default");

    const [existing] = await database.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existing) {
      await database.db.insert(users).values({
        id: userId,
        displayName: userId === "user_local_default" ? "Local SocialMCP Developer" : null,
        status: "active"
      });
    } else if (existing.status === "disabled") {
      return c.json({ ok: false, error: "USER_DISABLED" }, 403);
    }

    try {
      const token = await issueUserJwt(userId);
      return c.json({ ok: true, token, userId });
    } catch (error) {
      if (error instanceof JwtError) {
        return c.json({ ok: false, error: error.code, message: error.message }, 500);
      }
      throw error;
    }
  });

  app.get("/auth/me", async (c) => {
    const token = parseBearerAuthorization(c.req.header("authorization"));
    if (!token) {
      return c.json({ ok: false, error: "UNAUTHORIZED" }, 401);
    }

    try {
      const { userId } = await verifyUserJwt(token);
      const [user] = await database.db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user) {
        return c.json({ ok: false, error: "USER_NOT_FOUND" }, 401);
      }
      if (user.status === "disabled") {
        return c.json({ ok: false, error: "USER_DISABLED" }, 403);
      }
      return c.json({ ok: true, userId: user.id, status: user.status });
    } catch (error) {
      if (error instanceof JwtError) {
        return c.json({ ok: false, error: error.code }, 401);
      }
      throw error;
    }
  });
}
