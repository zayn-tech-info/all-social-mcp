import { readFileSync } from "node:fs";
import {
  connectedAccounts,
  createDb,
  posts,
  postVariants,
  scheduledPosts,
  users,
  type SocialMcpDatabase,
} from "@socialmcp/database";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  claimOAuthConnectedAccount,
  collapseDuplicateConnectedAccountsForUser,
  normalizePlatformUsername,
  upsertOAuthConnectedAccount,
} from "./connected-account-oauth.js";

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

  it("normalizes platform usernames for duplicate matching", () => {
    expect(normalizePlatformUsername(" @Foo ")).toBe("foo");
    expect(normalizePlatformUsername("a@b.com")).toBe("a@b.com");
  });

  it("claims by username when LinkedIn subject changes on reconnect", async () => {
    await database.db.insert(connectedAccounts).values({
      id: "acct_linkedin_personal_old",
      userId: "user_product_a",
      platform: "linkedin_personal",
      platformAccountId: "old_sub",
      platformUsername: "person@example.com",
      displayName: "Person",
      accessTokenEncrypted: "old-token",
      status: "reconnect_required",
    });

    const claimed = await claimOAuthConnectedAccount(
      database,
      {
        id: "acct_linkedin_personal_new_sub",
        userId: "user_product_a",
        platform: "linkedin_personal",
        platformAccountId: "new_sub",
        platformUsername: "Person@example.com",
        displayName: "Person",
        accessTokenEncrypted: "fresh-token",
        refreshTokenEncrypted: "refresh",
        status: "active",
      },
      {
        accessTokenEncrypted: "fresh-token",
        refreshTokenEncrypted: "refresh",
        status: "active",
      },
    );

    expect(claimed.accountId).toBe("acct_linkedin_personal_old");
    const rows = database.sqlite
      .prepare(
        "select id, platform_account_id, status, access_token_encrypted from connected_accounts where platform = ?",
      )
      .all("linkedin_personal") as Array<{
      id: string;
      platform_account_id: string;
      status: string;
      access_token_encrypted: string;
    }>;
    expect(rows).toEqual([
      {
        id: "acct_linkedin_personal_old",
        platform_account_id: "new_sub",
        status: "active",
        access_token_encrypted: "fresh-token",
      },
    ]);
  });

  it("collapses an already-duplicated LinkedIn pair onto the active account", async () => {
    await database.db.insert(connectedAccounts).values([
      {
        id: "acct_linkedin_personal_old",
        userId: "user_product_a",
        platform: "linkedin_personal",
        platformAccountId: "old_sub",
        platformUsername: "person@example.com",
        accessTokenEncrypted: "dead-token",
        status: "reconnect_required",
      },
      {
        id: "acct_linkedin_personal_new",
        userId: "user_product_a",
        platform: "linkedin_personal",
        platformAccountId: "new_sub",
        platformUsername: "person@example.com",
        accessTokenEncrypted: "live-token",
        status: "active",
      },
    ]);

    await database.db.insert(posts).values({
      id: "post_1",
      userId: "user_product_a",
      baseContent: "hello",
      status: "scheduled",
    });
    await database.db.insert(postVariants).values({
      id: "variant_1",
      postId: "post_1",
      platform: "linkedin_personal",
      connectedAccountId: "acct_linkedin_personal_old",
      contentText: "hello",
    });
    await database.db.insert(scheduledPosts).values({
      id: "sched_1",
      postVariantId: "variant_1",
      userId: "user_product_a",
      platform: "linkedin_personal",
      connectedAccountId: "acct_linkedin_personal_old",
      publishAt: "2026-08-11T00:00:00.000Z",
      status: "scheduled",
      attemptCount: 0,
      idempotencyKey: "idem_1",
    });

    const result = await collapseDuplicateConnectedAccountsForUser(
      database,
      "user_product_a",
      "linkedin_personal",
    );

    expect(result.removedIds).toEqual(["acct_linkedin_personal_old"]);
    const accounts = database.sqlite
      .prepare("select id, status from connected_accounts where platform = ?")
      .all("linkedin_personal") as Array<{ id: string; status: string }>;
    expect(accounts).toEqual([
      { id: "acct_linkedin_personal_new", status: "active" },
    ]);
    const schedule = database.sqlite
      .prepare("select connected_account_id from scheduled_posts where id = ?")
      .get("sched_1") as { connected_account_id: string };
    expect(schedule.connected_account_id).toBe("acct_linkedin_personal_new");
  });
});
