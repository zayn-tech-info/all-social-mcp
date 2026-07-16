import type { Hono } from "hono";
import { OAuthError, handleOAuthCallback, hashOAuthState, createOAuthSessionService, getMetaOAuthCredentials, getThreadsOAuthCredentials } from "@socialmcp/oauth";
import { exchangeOAuthCodeForShortLivedToken, exchangeShortLivedForLongLivedToken, THREADS_OAUTH_SCOPE_STRING, exchangeLinkedInAuthCode, fetchLinkedInUserInfo, LINKEDIN_OAUTH_SCOPE_STRING, exchangeFacebookAuthCode, exchangeFacebookShortLivedForLongLived, fetchInstagramBusinessAccounts, pickInstagramConnectAccount, INSTAGRAM_OAUTH_SCOPE_STRING, InstagramOAuthError } from "@socialmcp/adapters";
import { loadEncryptionKey, encryptSecret } from "@socialmcp/crypto";
import { connectedAccounts, users, type SocialMcpDatabase } from "@socialmcp/database";
import { eq } from "drizzle-orm";

export function registerOAuthRoutes(app: Hono, database: SocialMcpDatabase) {
  app.get("/oauth/:provider/callback", async (c) => {
    const provider = c.req.param("provider");

    try {
      // 1. Consume session and validate OAuth callback parameters
      const sessionService = createOAuthSessionService(database);
      const result = await handleOAuthCallback({
        provider,
        query: {
          state: c.req.query("state"),
          code: c.req.query("code"),
          error: c.req.query("error"),
          error_description: c.req.query("error_description")
        },
        sessions: sessionService
      });

      // 2. Meta OAuth callback path maps to the Threads platform connector
      if (provider === "meta" || provider === "threads") {
        const platform = "threads";
        const { code, redirectUri } = result;

        if (!code) {
          throw new OAuthError("OAUTH_CODE_REQUIRED", "OAuth callback is missing authorization code.");
        }

        const credentials = getThreadsOAuthCredentials();
        if (!credentials) {
          throw new OAuthError(
            "OAUTH_TOKEN_EXCHANGE_FAILED",
            "THREADS_CLIENT_ID and THREADS_CLIENT_SECRET are required in environment variables."
          );
        }

        const { clientId, clientSecret } = credentials;

        // A. Exchange code for short-lived token
        const shortLived = await exchangeOAuthCodeForShortLivedToken({
          clientId,
          clientSecret,
          redirectUri,
          code,
          codeVerifier: result.pkceVerifier ?? undefined
        });

        // B. Exchange short-lived token for long-lived token
        const longLived = await exchangeShortLivedForLongLivedToken({
          clientSecret,
          accessToken: shortLived.access_token
        });

        // C. Fetch user details from Threads Graph API
        // Prefer /me id — OAuth token-exchange user_id is not always a valid Threads publish target.
        let threadsUserId = shortLived.user_id ? String(shortLived.user_id) : "";
        let platformUsername: string | null = null;
        let displayName: string | null = null;

        try {
          const meResponse = await fetch(
            `https://graph.threads.net/v1.0/me?fields=id,username,name&access_token=${longLived.access_token}`
          );
          if (meResponse.ok) {
            const meData = (await meResponse.json()) as { id?: string; username?: string; name?: string };
            if (meData.id) {
              threadsUserId = String(meData.id);
            }
            platformUsername = meData.username ?? null;
            displayName = meData.name ?? null;
          }
        } catch (meError) {
          console.error("[socialmcp:api] failed to fetch Threads user details, using fallback:", meError);
        }

        if (!threadsUserId) {
          throw new OAuthError(
            "OAUTH_TOKEN_EXCHANGE_FAILED",
            "Threads user id was missing from token exchange and /me profile lookup."
          );
        }

        // D. Encrypt access token
        const encryptionKey = loadEncryptionKey();
        const accessTokenEncrypted = encryptSecret(longLived.access_token, encryptionKey);
        
        // E. Ensure session user exists
        const ownerUserId = result.userId;
        if (!ownerUserId) {
          throw new OAuthError("OAUTH_SESSION_UNBOUND", "OAuth session is missing a userId.");
        }
        const [existingUser] = await database.db.select().from(users).where(eq(users.id, ownerUserId)).limit(1);
        if (!existingUser) {
          await database.db.insert(users).values({
            id: ownerUserId,
            displayName: ownerUserId === "user_local_default" ? "Local SocialMCP Developer" : null,
            status: "active"
          });
        } else if (existingUser.status === "disabled") {
          throw new OAuthError("USER_DISABLED", "This user is disabled.");
        }

        // F. Upsert connected account record
        const expiresAt = new Date(Date.now() + longLived.expires_in * 1000).toISOString();
        const accountId = `acct_${platform}_${threadsUserId}`;

        await database.db
          .insert(connectedAccounts)
          .values({
            id: accountId,
            userId: ownerUserId,
            platform,
            platformAccountId: threadsUserId,
            platformUsername,
            displayName: displayName ?? `Threads User ${threadsUserId}`,
            scopes: THREADS_OAUTH_SCOPE_STRING,
            accessTokenEncrypted,
            refreshTokenEncrypted: null,
            tokenType: "bearer",
            expiresAt,
            status: "active",
            metadataJson: JSON.stringify({
              scaffoldOnly: false,
              oauthUserId: shortLived.user_id ?? null,
              tokenIssuedAt: new Date().toISOString()
            })
          })
          .onConflictDoUpdate({
            target: [connectedAccounts.platform, connectedAccounts.platformAccountId],
            set: {
              platformUsername,
              displayName: displayName ?? `Threads User ${threadsUserId}`,
              scopes: THREADS_OAUTH_SCOPE_STRING,
              accessTokenEncrypted,
              expiresAt,
              status: "active",
              updatedAt: new Date().toISOString(),
              metadataJson: JSON.stringify({
                scaffoldOnly: false,
                oauthUserId: shortLived.user_id ?? null,
                tokenIssuedAt: new Date().toISOString()
              })
            }
          });

        return c.json({
          status: "connected",
          provider,
          platform,
          accountId,
          platformAccountId: threadsUserId,
          username: platformUsername
        });
      }

      // 3. LinkedIn Personal OAuth callback
      if (provider === "linkedin") {
        const platform = "linkedin_personal";
        const { code, redirectUri } = result;

        if (!code) {
          throw new OAuthError("OAUTH_CODE_REQUIRED", "OAuth callback is missing authorization code.");
        }

        const clientId = process.env.LINKEDIN_CLIENT_ID;
        const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;

        if (!clientId || !clientSecret) {
          throw new OAuthError(
            "OAUTH_TOKEN_EXCHANGE_FAILED",
            "LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET are required in environment variables."
          );
        }

        const token = await exchangeLinkedInAuthCode({
          clientId,
          clientSecret,
          redirectUri,
          code
        });

        const userInfo = await fetchLinkedInUserInfo(token.access_token);
        const encryptionKey = loadEncryptionKey();
        const accessTokenEncrypted = encryptSecret(token.access_token, encryptionKey);
        const refreshTokenEncrypted = token.refresh_token
          ? encryptSecret(token.refresh_token, encryptionKey)
          : null;

        const ownerUserId = result.userId;
        if (!ownerUserId) {
          throw new OAuthError("OAUTH_SESSION_UNBOUND", "OAuth session is missing a userId.");
        }
        const [existingUser] = await database.db.select().from(users).where(eq(users.id, ownerUserId)).limit(1);
        if (!existingUser) {
          await database.db.insert(users).values({
            id: ownerUserId,
            displayName: ownerUserId === "user_local_default" ? "Local SocialMCP Developer" : null,
            status: "active"
          });
        } else if (existingUser.status === "disabled") {
          throw new OAuthError("USER_DISABLED", "This user is disabled.");
        }

        const expiresAt = new Date(Date.now() + token.expires_in * 1000).toISOString();
        const accountId = `acct_${platform}_${userInfo.sub}`;
        const displayName = userInfo.name ?? `LinkedIn User ${userInfo.sub}`;
        const platformUsername = userInfo.email ?? userInfo.sub;
        const nowIso = new Date().toISOString();
        const metadata = {
          scaffoldOnly: false,
          personUrn: `urn:li:person:${userInfo.sub}`,
          tokenIssuedAt: nowIso,
          refreshTokenExpiresAt:
            token.refresh_token_expires_in != null
              ? new Date(Date.now() + token.refresh_token_expires_in * 1000).toISOString()
              : null
        };

        await database.db
          .insert(connectedAccounts)
          .values({
            id: accountId,
            userId: ownerUserId,
            platform,
            platformAccountId: userInfo.sub,
            platformUsername,
            displayName,
            scopes: LINKEDIN_OAUTH_SCOPE_STRING,
            accessTokenEncrypted,
            refreshTokenEncrypted,
            tokenType: "bearer",
            expiresAt,
            status: "active",
            metadataJson: JSON.stringify(metadata)
          })
          .onConflictDoUpdate({
            target: [connectedAccounts.platform, connectedAccounts.platformAccountId],
            set: {
              platformUsername,
              displayName,
              scopes: LINKEDIN_OAUTH_SCOPE_STRING,
              accessTokenEncrypted,
              refreshTokenEncrypted,
              expiresAt,
              status: "active",
              updatedAt: nowIso,
              metadataJson: JSON.stringify(metadata)
            }
          });

        return c.json({
          status: "connected",
          provider,
          platform,
          accountId,
          platformAccountId: userInfo.sub,
          username: platformUsername
        });
      }

      if (provider === "instagram") {
        const platform = "instagram";
        const { code, redirectUri } = result;

        if (!code) {
          throw new OAuthError("OAUTH_CODE_REQUIRED", "OAuth callback is missing authorization code.");
        }

        const credentials = getMetaOAuthCredentials();
        if (!credentials) {
          throw new OAuthError(
            "OAUTH_TOKEN_EXCHANGE_FAILED",
            "META_CLIENT_ID and META_CLIENT_SECRET are required in environment variables."
          );
        }

        const { clientId, clientSecret } = credentials;

        const shortLived = await exchangeFacebookAuthCode({
          clientId,
          clientSecret,
          redirectUri,
          code
        });

        const longLived = await exchangeFacebookShortLivedForLongLived({
          clientId,
          clientSecret,
          accessToken: shortLived.access_token
        });

        const igAccounts = await fetchInstagramBusinessAccounts(longLived.access_token);
        const { selected, connectWarning } = pickInstagramConnectAccount(igAccounts);

        const encryptionKey = loadEncryptionKey();
        const accessTokenEncrypted = encryptSecret(longLived.access_token, encryptionKey);

        const ownerUserId = result.userId;
        if (!ownerUserId) {
          throw new OAuthError("OAUTH_SESSION_UNBOUND", "OAuth session is missing a userId.");
        }
        const [existingUser] = await database.db.select().from(users).where(eq(users.id, ownerUserId)).limit(1);
        if (!existingUser) {
          await database.db.insert(users).values({
            id: ownerUserId,
            displayName: ownerUserId === "user_local_default" ? "Local SocialMCP Developer" : null,
            status: "active"
          });
        } else if (existingUser.status === "disabled") {
          throw new OAuthError("USER_DISABLED", "This user is disabled.");
        }

        const expiresIn = longLived.expires_in ?? 60 * 24 * 60 * 60;
        const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
        const tokenIssuedAt = new Date().toISOString();
        const accountId = `acct_${platform}_${selected.igUserId}`;
        const displayName = selected.displayName ?? selected.username ?? `Instagram ${selected.igUserId}`;
        const metadata = {
          scaffoldOnly: false,
          facebookPageId: selected.facebookPageId,
          facebookPageName: selected.facebookPageName,
          igUserId: selected.igUserId,
          username: selected.username,
          igDisplayName: selected.displayName,
          tokenIssuedAt,
          connectWarning
        };

        await database.db
          .insert(connectedAccounts)
          .values({
            id: accountId,
            userId: ownerUserId,
            platform,
            platformAccountId: selected.igUserId,
            platformUsername: selected.username,
            displayName,
            scopes: INSTAGRAM_OAUTH_SCOPE_STRING,
            accessTokenEncrypted,
            refreshTokenEncrypted: null,
            tokenType: "bearer",
            expiresAt,
            status: "active",
            metadataJson: JSON.stringify(metadata)
          })
          .onConflictDoUpdate({
            target: [connectedAccounts.platform, connectedAccounts.platformAccountId],
            set: {
              platformUsername: selected.username,
              displayName,
              scopes: INSTAGRAM_OAUTH_SCOPE_STRING,
              accessTokenEncrypted,
              expiresAt,
              status: "active",
              updatedAt: new Date().toISOString(),
              metadataJson: JSON.stringify(metadata)
            }
          });

        return c.json({
          status: "connected",
          provider,
          platform,
          accountId,
          platformAccountId: selected.igUserId,
          username: selected.username,
          connectWarning
        });
      }

      // 4. Fallback mock behaviour for other providers (tiktok, etc.)
      return c.json({
        ...result,
        scaffoldOnly: true
      });
    } catch (error) {
      if (error instanceof InstagramOAuthError) {
        return c.json(
          {
            error: "OAUTH_INSTAGRAM_ACCOUNT_NOT_FOUND",
            message: error.message
          },
          400
        );
      }

      if (error instanceof OAuthError) {
        const status: 400 | 409 | 410 =
          error.status === 409 ? 409 : error.status === 410 ? 410 : 400;

        return c.json(
          {
            error: error.code,
            message: error.message
          },
          status
        );
      }

      return c.json(
        {
          error: "OAUTH_CALLBACK_FAILED",
          message: error instanceof Error ? error.message : "OAuth callback failed."
        },
        500
      );
    }
  });
}
