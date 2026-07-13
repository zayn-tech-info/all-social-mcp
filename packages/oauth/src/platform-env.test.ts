import { describe, expect, it } from "vitest";
import {
  getInstagramRedirectUri,
  getMetaOAuthCredentials,
  getThreadsOAuthCredentials,
  getThreadsRedirectUri
} from "./platform-env.js";

describe("platform-env OAuth credentials", () => {
  it("reads Threads credentials from THREADS_* with META_* fallback", () => {
    const threadsOnly = getThreadsOAuthCredentials({
      THREADS_CLIENT_ID: "threads-id",
      THREADS_CLIENT_SECRET: "threads-secret",
      META_CLIENT_ID: "meta-id",
      META_CLIENT_SECRET: "meta-secret"
    });
    expect(threadsOnly).toEqual({ clientId: "threads-id", clientSecret: "threads-secret" });

    const metaFallback = getThreadsOAuthCredentials({
      META_CLIENT_ID: "meta-id",
      META_CLIENT_SECRET: "meta-secret"
    });
    expect(metaFallback).toEqual({ clientId: "meta-id", clientSecret: "meta-secret" });
  });

  it("reads Instagram Facebook Login credentials from META_* only", () => {
    const instagram = getMetaOAuthCredentials({
      THREADS_CLIENT_ID: "threads-id",
      THREADS_CLIENT_SECRET: "threads-secret",
      META_CLIENT_ID: "meta-id",
      META_CLIENT_SECRET: "meta-secret"
    });
    expect(instagram).toEqual({ clientId: "meta-id", clientSecret: "meta-secret" });
  });

  it("uses separate redirect URIs for Threads and Instagram", () => {
    const env = {
      THREADS_REDIRECT_URI: "https://localhost:3333/oauth/meta/callback",
      INSTAGRAM_REDIRECT_URI: "https://localhost:3333/oauth/instagram/callback",
      META_REDIRECT_URI: "https://localhost:3333/oauth/legacy/callback"
    };
    expect(getThreadsRedirectUri(env)).toBe("https://localhost:3333/oauth/meta/callback");
    expect(getInstagramRedirectUri(env)).toBe("https://localhost:3333/oauth/instagram/callback");
  });
});
