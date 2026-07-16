import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  JwtError,
  hashTokenFingerprint,
  issueUserJwt,
  parseBearerAuthorization,
  verifyUserJwt
} from "./jwt.js";

describe("jwt helpers", () => {
  const previousSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = "test-jwt-secret-for-unit";
  });

  afterEach(() => {
    if (previousSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousSecret;
    }
  });

  // covers: AC-1
  it("issues a token whose sub is the user id", async () => {
    const token = await issueUserJwt("user_product_1");
    const verified = await verifyUserJwt(token);
    expect(verified.userId).toBe("user_product_1");
  });

  // covers: AC-1
  it("rejects missing JWT_SECRET when issuing", async () => {
    delete process.env.JWT_SECRET;
    await expect(issueUserJwt("user_a")).rejects.toMatchObject({
      code: "JWT_SECRET_MISSING"
    });
  });

  // covers: AC-1
  it("rejects tampered or wrong secret tokens", async () => {
    const token = await issueUserJwt("user_a");
    await expect(verifyUserJwt(token, { secret: "other-secret" })).rejects.toBeInstanceOf(JwtError);
    await expect(verifyUserJwt(token, { secret: "other-secret" })).rejects.toMatchObject({
      code: "JWT_INVALID"
    });
  });

  // covers: AC-1
  it("parses Bearer authorization headers", () => {
    expect(parseBearerAuthorization("Bearer abc.def.ghi")).toBe("abc.def.ghi");
    expect(parseBearerAuthorization("bearer abc.def.ghi")).toBe("abc.def.ghi");
    expect(parseBearerAuthorization("Basic nope")).toBeNull();
    expect(parseBearerAuthorization(undefined)).toBeNull();
  });

  it("fingerprints tokens without leaking the raw value", () => {
    const fingerprint = hashTokenFingerprint("secret-token-value");
    expect(fingerprint).toHaveLength(16);
    expect(fingerprint).not.toContain("secret");
  });
});
