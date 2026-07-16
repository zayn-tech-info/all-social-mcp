import { readFileSync } from "node:fs";
import { createDb, users } from "@socialmcp/database";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  IdentityError,
  createToolContext,
  ensureCurrentUser,
  localDefaultUserId,
  resolveLocalUserId
} from "./context.js";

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

describe("ToolContext identity", () => {
  const previousUserId = process.env.SOCIALMCP_USER_ID;
  let close: (() => void) | undefined;

  beforeEach(() => {
    delete process.env.SOCIALMCP_USER_ID;
  });

  afterEach(() => {
    close?.();
    close = undefined;
    if (previousUserId === undefined) {
      delete process.env.SOCIALMCP_USER_ID;
    } else {
      process.env.SOCIALMCP_USER_ID = previousUserId;
    }
  });

  // covers: AC-1
  it("defaults to user_local_default when SOCIALMCP_USER_ID is unset", () => {
    expect(resolveLocalUserId({})).toBe(localDefaultUserId);
    const database = createDb(":memory:");
    applyMigrations(database.sqlite);
    const context = createToolContext({ database });
    close = () => database.close();
    expect(context.userId).toBe(localDefaultUserId);
  });

  // covers: AC-1
  it("uses SOCIALMCP_USER_ID when set", () => {
    process.env.SOCIALMCP_USER_ID = " user_from_env ";
    expect(resolveLocalUserId()).toBe("user_from_env");
    const database = createDb(":memory:");
    applyMigrations(database.sqlite);
    const context = createToolContext({ database });
    close = () => database.close();
    expect(context.userId).toBe("user_from_env");
  });

  // covers: AC-1
  it("upserts an unknown user id as active", async () => {
    const database = createDb(":memory:");
    applyMigrations(database.sqlite);
    const context = createToolContext({ database, userId: "product_user_42" });
    close = () => database.close();

    await expect(ensureCurrentUser(context)).resolves.toBe("product_user_42");
    const [row] = await database.db.select().from(users).where(eq(users.id, "product_user_42")).limit(1);
    expect(row?.status).toBe("active");
  });

  // covers: AC-7
  it("rejects disabled users with USER_DISABLED", async () => {
    const database = createDb(":memory:");
    applyMigrations(database.sqlite);
    const context = createToolContext({ database, userId: "disabled_user" });
    close = () => database.close();

    await ensureCurrentUser(context);
    await database.db.update(users).set({ status: "disabled" }).where(eq(users.id, "disabled_user"));

    await expect(ensureCurrentUser(context)).rejects.toBeInstanceOf(IdentityError);
    await expect(ensureCurrentUser(context)).rejects.toMatchObject({ code: "USER_DISABLED" });
  });
});
