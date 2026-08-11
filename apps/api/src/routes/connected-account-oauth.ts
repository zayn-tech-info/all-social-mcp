import { and, eq, or } from "drizzle-orm";
import {
  connectedAccounts,
  platformWebhookEvents,
  postVariants,
  publishLogs,
  scheduledPosts,
  type SocialMcpDatabase,
} from "@socialmcp/database";
import { OAuthError } from "@socialmcp/oauth";

const legacyLocalUserId = "user_local_default";

type ConnectedAccountInsert = typeof connectedAccounts.$inferInsert;
type ConnectedAccountRow = typeof connectedAccounts.$inferSelect;

export function normalizePlatformUsername(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase().replace(/^@+/, "");
  return normalized.length > 0 ? normalized : null;
}

async function reassignConnectedAccountRefs(
  database: SocialMcpDatabase,
  fromAccountId: string,
  toAccountId: string,
): Promise<void> {
  if (fromAccountId === toAccountId) return;

  await database.db
    .update(scheduledPosts)
    .set({ connectedAccountId: toAccountId })
    .where(eq(scheduledPosts.connectedAccountId, fromAccountId));

  await database.db
    .update(postVariants)
    .set({ connectedAccountId: toAccountId })
    .where(eq(postVariants.connectedAccountId, fromAccountId));

  await database.db
    .update(publishLogs)
    .set({ connectedAccountId: toAccountId })
    .where(eq(publishLogs.connectedAccountId, fromAccountId));

  await database.db
    .update(platformWebhookEvents)
    .set({ connectedAccountId: toAccountId })
    .where(eq(platformWebhookEvents.connectedAccountId, fromAccountId));
}

export async function upsertOAuthConnectedAccount(
  database: SocialMcpDatabase,
  values: ConnectedAccountInsert,
  update: Partial<ConnectedAccountInsert>,
): Promise<void> {
  const [claimed] = await database.db
    .insert(connectedAccounts)
    .values(values)
    .onConflictDoUpdate({
      target: [
        connectedAccounts.platform,
        connectedAccounts.platformAccountId,
      ],
      set: {
        ...update,
        userId: values.userId,
      },
      setWhere: or(
        eq(connectedAccounts.userId, values.userId),
        eq(connectedAccounts.userId, legacyLocalUserId),
      ),
    })
    .returning({ userId: connectedAccounts.userId });

  if (claimed?.userId !== values.userId) {
    throw new OAuthError(
      "OAUTH_ACCOUNT_OWNED_BY_ANOTHER_USER",
      "This social account is already connected to another product user.",
      409,
    );
  }
}

/**
 * OAuth connect/reconnect for one platform account.
 * Unique key is normally (platform, platformAccountId). When LinkedIn (or
 * another provider) issues a new subject for the same email/handle, we keep
 * the existing same-user row and refresh tokens in place so schedules and
 * UI do not grow duplicate connectors.
 */
export async function claimOAuthConnectedAccount(
  database: SocialMcpDatabase,
  values: ConnectedAccountInsert,
  update: Partial<ConnectedAccountInsert>,
): Promise<{ accountId: string }> {
  const usernameKey = normalizePlatformUsername(values.platformUsername);
  const nowIso = values.updatedAt ?? new Date().toISOString();

  const sameUserPlatform = await database.db
    .select()
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.userId, values.userId),
        eq(connectedAccounts.platform, values.platform),
      ),
    );

  const byPlatformAccountId = sameUserPlatform.find(
    (row) => row.platformAccountId === values.platformAccountId,
  );
  const byUsername =
    usernameKey == null
      ? undefined
      : sameUserPlatform.find(
          (row) =>
            normalizePlatformUsername(row.platformUsername) === usernameKey,
        );

  // Same logical person (email/handle) but provider issued a new subject.
  if (
    byUsername &&
    byUsername.platformAccountId !== values.platformAccountId
  ) {
    const keep = byUsername;
    if (byPlatformAccountId && byPlatformAccountId.id !== keep.id) {
      await reassignConnectedAccountRefs(
        database,
        byPlatformAccountId.id,
        keep.id,
      );
      await database.db
        .delete(connectedAccounts)
        .where(eq(connectedAccounts.id, byPlatformAccountId.id));
    }

    await database.db
      .update(connectedAccounts)
      .set({
        platformUsername: values.platformUsername ?? keep.platformUsername,
        displayName: values.displayName ?? keep.displayName,
        scopes: values.scopes ?? keep.scopes,
        accessTokenEncrypted: values.accessTokenEncrypted,
        refreshTokenEncrypted: values.refreshTokenEncrypted ?? null,
        tokenType: values.tokenType ?? keep.tokenType,
        expiresAt: values.expiresAt ?? keep.expiresAt,
        metadataJson: values.metadataJson ?? keep.metadataJson,
        ...update,
        userId: values.userId,
        platformAccountId: values.platformAccountId,
        status: "active",
        updatedAt: nowIso,
      })
      .where(eq(connectedAccounts.id, keep.id));

    return { accountId: keep.id };
  }

  await upsertOAuthConnectedAccount(database, values, update);

  // Collapse any leftover same-username twins (e.g. prior reconnect_required).
  if (usernameKey) {
    const after = await database.db
      .select()
      .from(connectedAccounts)
      .where(
        and(
          eq(connectedAccounts.userId, values.userId),
          eq(connectedAccounts.platform, values.platform),
        ),
      );

    const keep =
      after.find((row) => row.platformAccountId === values.platformAccountId) ??
      after.find(
        (row) =>
          normalizePlatformUsername(row.platformUsername) === usernameKey,
      );

    if (keep) {
      const duplicates = after.filter(
        (row) =>
          row.id !== keep.id &&
          normalizePlatformUsername(row.platformUsername) === usernameKey,
      );
      for (const duplicate of duplicates) {
        await reassignConnectedAccountRefs(database, duplicate.id, keep.id);
        await database.db
          .delete(connectedAccounts)
          .where(eq(connectedAccounts.id, duplicate.id));
      }
      return { accountId: keep.id };
    }
  }

  return { accountId: values.id };
}

/** One-shot cleanup for already-duplicated same-user platform rows. */
export async function collapseDuplicateConnectedAccountsForUser(
  database: SocialMcpDatabase,
  userId: string,
  platform: string,
): Promise<{ removedIds: string[] }> {
  const rows = await database.db
    .select()
    .from(connectedAccounts)
    .where(
      and(
        eq(connectedAccounts.userId, userId),
        eq(connectedAccounts.platform, platform),
      ),
    );

  const removedIds: string[] = [];
  const groups = new Map<string, ConnectedAccountRow[]>();
  for (const row of rows) {
    const key = normalizePlatformUsername(row.platformUsername);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const keep =
      group.find((row) => row.status === "active") ??
      [...group].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]!;
    for (const duplicate of group) {
      if (duplicate.id === keep.id) continue;
      await reassignConnectedAccountRefs(database, duplicate.id, keep.id);
      await database.db
        .delete(connectedAccounts)
        .where(eq(connectedAccounts.id, duplicate.id));
      removedIds.push(duplicate.id);
    }
  }

  return { removedIds };
}
