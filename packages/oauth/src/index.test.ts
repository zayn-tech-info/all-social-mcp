import { describe, expect, it } from "vitest";
import { createDb } from "@socialmcp/database";
import {
  OAuthError,
  createOAuthSessionService,
  createPkceChallenge,
  createPkcePair,
  expectedCallbackUri,
  generateOAuthState,
  generatePkceVerifier,
  handleOAuthCallback,
  hashOAuthState,
  validateRedirectUri,
  verifyOAuthState
} from "./index.js";

function createInMemorySessionService() {
  const database = createDb(":memory:");

  database.sqlite.exec(`
    CREATE TABLE oauth_sessions (
      id text PRIMARY KEY NOT NULL,
      provider text NOT NULL,
      platform text NOT NULL,
      state_hash text NOT NULL,
      pkce_verifier text,
      redirect_uri text NOT NULL,
      status text DEFAULT 'pending' NOT NULL,
      expires_at text NOT NULL,
      metadata_json text,
      created_at text DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at text DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
    CREATE UNIQUE INDEX oauth_sessions_state_hash_unique ON oauth_sessions (state_hash);
    CREATE INDEX oauth_sessions_provider_status_idx ON oauth_sessions (provider, status);
    CREATE INDEX oauth_sessions_expires_at_idx ON oauth_sessions (expires_at);
  `);

  return {
    database,
    service: createOAuthSessionService(database)
  };
}

describe("OAuth state", () => {
  it("generates and verifies state hashes", () => {
    const state = generateOAuthState();
    const hash = hashOAuthState(state);

    expect(state.length).toBeGreaterThan(30);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyOAuthState(state, hash)).toBe(true);
    expect(verifyOAuthState(`${state}x`, hash)).toBe(false);
  });
});

describe("PKCE", () => {
  it("generates verifier and S256 challenge values", () => {
    const verifier = generatePkceVerifier();
    const challenge = createPkceChallenge(verifier);
    const pair = createPkcePair();

    expect(verifier).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(pair.method).toBe("S256");
    expect(createPkceChallenge(pair.verifier)).toBe(pair.challenge);
  });
});

describe("redirect validation", () => {
  it("allows the configured local callback URI", () => {
    expect(validateRedirectUri("mock", "http://localhost:3333/oauth/mock/callback")).toBe(
      "http://localhost:3333/oauth/mock/callback"
    );
    expect(expectedCallbackUri("mock")).toBe("http://localhost:3333/oauth/mock/callback");
  });

  it("uses THREADS_REDIRECT_URI when set for meta provider", () => {
    const env = {
      ...process.env,
      THREADS_REDIRECT_URI: "https://localhost:3333/oauth/meta/callback"
    };
    expect(expectedCallbackUri("meta", env)).toBe("https://localhost:3333/oauth/meta/callback");
    expect(validateRedirectUri("meta", "https://localhost:3333/oauth/meta/callback", env)).toBe(
      "https://localhost:3333/oauth/meta/callback"
    );
  });

  it("uses INSTAGRAM_REDIRECT_URI when set for instagram provider", () => {
    const env = {
      ...process.env,
      INSTAGRAM_REDIRECT_URI: "https://localhost:3333/oauth/instagram/callback"
    };
    expect(expectedCallbackUri("instagram", env)).toBe("https://localhost:3333/oauth/instagram/callback");
    expect(validateRedirectUri("instagram", "https://localhost:3333/oauth/instagram/callback", env)).toBe(
      "https://localhost:3333/oauth/instagram/callback"
    );
  });

  it("uses LINKEDIN_REDIRECT_URI when set for linkedin provider", () => {
    const env = {
      ...process.env,
      LINKEDIN_REDIRECT_URI: "https://localhost:3333/oauth/linkedin/callback"
    };
    expect(expectedCallbackUri("linkedin", env)).toBe("https://localhost:3333/oauth/linkedin/callback");
    expect(validateRedirectUri("linkedin", "https://localhost:3333/oauth/linkedin/callback", env)).toBe(
      "https://localhost:3333/oauth/linkedin/callback"
    );
  });

  it("rejects mismatched redirect URIs", () => {
    expect(() => validateRedirectUri("mock", "http://localhost:3333/oauth/other/callback")).toThrow(OAuthError);
  });
});

describe("OAuth session service", () => {
  it("creates and consumes pending sessions", async () => {
    const { database, service } = createInMemorySessionService();

    try {
      const session = await service.create({
        provider: "mock",
        platform: "threads",
        redirectUri: "http://localhost:3333/oauth/mock/callback"
      });

      const consumed = await service.consume({
        provider: "mock",
        state: session.state
      });

      expect(consumed.id).toBe(session.id);
      expect(consumed.platform).toBe("threads");
      expect(consumed.pkceVerifier).toBe(session.pkceVerifier);
    } finally {
      database.close();
    }
  });

  it("rejects reused sessions", async () => {
    const { database, service } = createInMemorySessionService();

    try {
      const session = await service.create({
        provider: "mock",
        platform: "threads",
        redirectUri: "http://localhost:3333/oauth/mock/callback"
      });

      await service.consume({ provider: "mock", state: session.state });

      await expect(service.consume({ provider: "mock", state: session.state })).rejects.toMatchObject({
        code: "OAUTH_SESSION_ALREADY_USED"
      });
    } finally {
      database.close();
    }
  });

  it("rejects expired sessions", async () => {
    const { database, service } = createInMemorySessionService();

    try {
      const session = await service.create({
        provider: "mock",
        platform: "threads",
        redirectUri: "http://localhost:3333/oauth/mock/callback",
        ttlMs: -1
      });

      await expect(service.consume({ provider: "mock", state: session.state })).rejects.toMatchObject({
        code: "OAUTH_SESSION_EXPIRED"
      });
    } finally {
      database.close();
    }
  });

  it("rejects provider mismatches as missing sessions", async () => {
    const { database, service } = createInMemorySessionService();

    try {
      const session = await service.create({
        provider: "mock",
        platform: "threads",
        redirectUri: "http://localhost:3333/oauth/mock/callback"
      });

      await expect(service.consume({ provider: "other", state: session.state })).rejects.toMatchObject({
        code: "OAUTH_SESSION_NOT_FOUND"
      });
    } finally {
      database.close();
    }
  });
});

describe("OAuth callback handler", () => {
  it("handles mocked success callbacks", async () => {
    const result = await handleOAuthCallback({
      provider: "mock",
      query: {
        state: "state-value",
        code: "auth-code"
      },
      sessions: {
        async consume() {
          return {
            id: "session_123",
            provider: "mock",
            platform: "threads",
            pkceVerifier: "verifier",
            redirectUri: "http://localhost:3333/oauth/mock/callback"
          };
        }
      }
    });

    expect(result).toEqual({
      status: "oauth_callback_received",
      provider: "mock",
      platform: "threads",
      sessionId: "session_123",
      pkceVerifier: "verifier",
      redirectUri: "http://localhost:3333/oauth/mock/callback",
      code: "auth-code"
    });
  });

  it("rejects missing state", async () => {
    await expect(
      handleOAuthCallback({
        provider: "mock",
        query: { code: "auth-code" },
        sessions: {
          async consume() {
            throw new Error("should not be called");
          }
        }
      })
    ).rejects.toMatchObject({ code: "OAUTH_STATE_REQUIRED" });
  });

  it("returns provider errors safely", async () => {
    await expect(
      handleOAuthCallback({
        provider: "mock",
        query: { error: "access_denied", error_description: "Bearer provider-secret" },
        sessions: {
          async consume() {
            throw new Error("should not be called");
          }
        }
      })
    ).rejects.toMatchObject({
      code: "OAUTH_PROVIDER_ERROR",
      message: "{\"error\":\"access_denied\",\"error_description\":\"Bearer [REDACTED]\"}"
    });
  });

  it("rejects reused state from mocked session consumers", async () => {
    await expect(
      handleOAuthCallback({
        provider: "mock",
        query: { state: "state-value", code: "auth-code" },
        sessions: {
          async consume() {
            throw new OAuthError("OAUTH_SESSION_ALREADY_USED", "OAuth session was already used.", 409);
          }
        }
      })
    ).rejects.toMatchObject({ code: "OAUTH_SESSION_ALREADY_USED" });
  });
});

