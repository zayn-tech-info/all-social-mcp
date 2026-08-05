import { eq, or } from "drizzle-orm";
import {
  connectedAccounts,
  type SocialMcpDatabase,
} from "@socialmcp/database";
import { OAuthError } from "@socialmcp/oauth";

const legacyLocalUserId = "user_local_default";

type ConnectedAccountInsert = typeof connectedAccounts.$inferInsert;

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
