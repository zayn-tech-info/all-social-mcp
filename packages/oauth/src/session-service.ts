import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { oauthSessions, type SocialMcpDatabase } from "@socialmcp/database";
import { createPkcePair } from "./pkce.js";
import { validateRedirectUri } from "./redirect.js";
import { generateOAuthState, hashOAuthState, verifyOAuthState } from "./state.js";
import { OAuthError } from "./errors.js";

export interface CreateOAuthSessionInput {
  provider: string;
  platform: string;
  redirectUri: string;
  ttlMs?: number;
  metadata?: Record<string, unknown>;
}

export interface OAuthSessionService {
  create(input: CreateOAuthSessionInput): Promise<{
    id: string;
    provider: string;
    platform: string;
    state: string;
    stateHash: string;
    pkceVerifier: string;
    pkceChallenge: string;
    redirectUri: string;
    expiresAt: string;
  }>;
  consume(input: { provider: string; state: string }): Promise<{
    id: string;
    provider: string;
    platform: string;
    pkceVerifier: string | null;
    redirectUri: string;
  }>;
  expireSession(id: string): Promise<void>;
}

export function createOAuthSessionService(database: SocialMcpDatabase): OAuthSessionService {
  return {
    async create(input) {
      const redirectUri = validateRedirectUri(input.provider, input.redirectUri);
      const state = generateOAuthState();
      const stateHash = hashOAuthState(state);
      const pkce = createPkcePair();
      const expiresAt = new Date(Date.now() + (input.ttlMs ?? 10 * 60 * 1000)).toISOString();
      const id = randomUUID();

      await database.db.insert(oauthSessions).values({
        id,
        provider: input.provider,
        platform: input.platform,
        stateHash,
        pkceVerifier: pkce.verifier,
        redirectUri,
        status: "pending",
        expiresAt,
        metadataJson: input.metadata ? JSON.stringify(input.metadata) : null
      });

      return {
        id,
        provider: input.provider,
        platform: input.platform,
        state,
        stateHash,
        pkceVerifier: pkce.verifier,
        pkceChallenge: pkce.challenge,
        redirectUri,
        expiresAt
      };
    },

    async consume(input) {
      const [session] = await database.db
        .select()
        .from(oauthSessions)
        .where(and(eq(oauthSessions.provider, input.provider), eq(oauthSessions.stateHash, hashOAuthState(input.state))))
        .limit(1);

      if (!session) {
        throw new OAuthError("OAUTH_SESSION_NOT_FOUND", "OAuth session was not found.");
      }

      if (session.provider !== input.provider) {
        throw new OAuthError("OAUTH_PROVIDER_MISMATCH", "OAuth provider does not match pending session.");
      }

      if (session.status === "consumed") {
        throw new OAuthError("OAUTH_SESSION_ALREADY_USED", "OAuth session was already used.", 409);
      }

      if (session.status === "expired" || Date.parse(session.expiresAt) <= Date.now()) {
        await database.db.update(oauthSessions).set({ status: "expired" }).where(eq(oauthSessions.id, session.id));
        throw new OAuthError("OAUTH_SESSION_EXPIRED", "OAuth session has expired.", 410);
      }

      if (!verifyOAuthState(input.state, session.stateHash)) {
        throw new OAuthError("OAUTH_SESSION_NOT_FOUND", "OAuth session state is invalid.");
      }

      await database.db.update(oauthSessions).set({ status: "consumed" }).where(eq(oauthSessions.id, session.id));

      return {
        id: session.id,
        provider: session.provider,
        platform: session.platform,
        pkceVerifier: session.pkceVerifier,
        redirectUri: session.redirectUri
      };
    },

    async expireSession(id) {
      await database.db.update(oauthSessions).set({ status: "expired" }).where(eq(oauthSessions.id, id));
    }
  };
}
