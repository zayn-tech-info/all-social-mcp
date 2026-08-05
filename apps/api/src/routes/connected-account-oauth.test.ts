import { readFileSync } from "node:fs";
import {
  connectedAccounts,
  createDb,
  users,
  type SocialMcpDatabase,
} from "@socialmcp/database";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { upsertOAuthConnectedAccount } from "./connected-account-oauth.js";

function applyMigrations(sqlite: { exec: (sql: string) => void }): void {
  for (const migration of [
    "../../../../packages/database/drizzle/0000_opposite_doctor_doom.sql",
    "../../../../packages/database/drizzle/0001_past_meggan.sql",
    "../../../../packages/database/drizzle/0002_scheduled_original_publish.sql",
    "../../../../packages/database/drizzle/0003_crazy_caretaker.sql",
    "../../../../packages/database/drizzle/0004_multi_tenant_identity.sql",
  ]) {
    sqlite.exec(readFileSync(new URL(migration, import.meta.url), "utf8"));
  }
}

function accountValues(userId: string, token: string) {
  return {
    id: "acct_threads_123",
    userId,
    platform: "threads",
    platformAccountId: "123",
    platformUsername: "example",
    accessTokenEncrypted: token,
    status: "active",
  };
}

describe("OAuth connected account ownership", () => {
  let database: SocialMcpDatabase;

  beforeEach(async () => {
    database = createDb(":memory:");
    applyMigrations(database.sqlite);
    await database.db.insert(users).values([
      { id: "user_product_a", status: "active" },
      { id: "user_product_b", status: "active" },
    ]);
  });

  afterEach(() => {
    database.close();
  });

  it("moves a legacy local account to the verified OAuth owner", async () => {
    await database.db
      .insert(connectedAccounts)
      .values(accountValues("user_local_default", "old-token"));

    await upsertOAuthConnectedAccount(
      database,
      accountValues("user_product_a", "new-token"),
      { accessTokenEncrypted: "new-token" },
    );

    const row = database.sqlite
      .prepare(
        "select user_id, access_token_encrypted from connected_accounts where id = ?",
      )
      .get("acct_threads_123") as {
      user_id: string;
      access_token_encrypted: string;
    };
    expect(row).toEqual({
      user_id: "user_product_a",
      access_token_encrypted: "new-token",
    });
  });

  it("refreshes tokens when the OAuth owner is unchanged", async () => {
    await database.db
      .insert(connectedAccounts)
      .values(accountValues("user_product_a", "old-token"));

    await upsertOAuthConnectedAccount(
      database,
      accountValues("user_product_a", "new-token"),
      { accessTokenEncrypted: "new-token" },
    );

    const row = database.sqlite
      .prepare(
        "select user_id, access_token_encrypted from connected_accounts where id = ?",
      )
      .get("acct_threads_123") as {
      user_id: string;
      access_token_encrypted: string;
    };
    expect(row).toEqual({
      user_id: "user_product_a",
      access_token_encrypted: "new-token",
    });
  });

  it("rejects a different product owner without changing tokens", async () => {
    await database.db
      .insert(connectedAccounts)
      .values(accountValues("user_product_b", "owner-b-token"));

    await expect(
      upsertOAuthConnectedAccount(
        database,
        accountValues("user_product_a", "attacker-token"),
        { accessTokenEncrypted: "attacker-token" },
      ),
    ).rejects.toMatchObject({
      code: "OAUTH_ACCOUNT_OWNED_BY_ANOTHER_USER",
      status: 409,
    });

    const row = database.sqlite
      .prepare(
        "select user_id, access_token_encrypted from connected_accounts where id = ?",
      )
      .get("acct_threads_123") as {
      user_id: string;
      access_token_encrypted: string;
    };
    expect(row).toEqual({
      user_id: "user_product_b",
      access_token_encrypted: "owner-b-token",
    });
  });
});
