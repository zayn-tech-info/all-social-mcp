import { describe, expect, it } from "vitest";
import {
  EncryptionKeyError,
  SecretDecryptionError,
  decryptSecret,
  encryptSecret,
  fingerprintSecret,
  loadEncryptionKey,
  redactSecrets,
  safeEqual,
  validateEncryptionKey
} from "./index.js";

const key = Buffer.alloc(32, 7);
const keyBase64 = key.toString("base64");

describe("validateEncryptionKey", () => {
  it("accepts a base64 key that decodes to 32 bytes", () => {
    expect(validateEncryptionKey(keyBase64)).toEqual(key);
  });

  it("rejects missing keys", () => {
    expect(() => validateEncryptionKey(undefined)).toThrow(EncryptionKeyError);
  });

  it("rejects non-base64 keys", () => {
    expect(() => validateEncryptionKey("not a base64 key")).toThrow("base64");
  });

  it("rejects keys that decode to the wrong length", () => {
    expect(() => validateEncryptionKey(Buffer.alloc(16, 1).toString("base64"))).toThrow("32 bytes");
  });
});

describe("loadEncryptionKey", () => {
  it("loads TOKEN_ENCRYPTION_KEY from an env object", () => {
    expect(loadEncryptionKey({ TOKEN_ENCRYPTION_KEY: keyBase64 })).toEqual(key);
  });
});

describe("secret encryption", () => {
  it("encrypts and decrypts a secret", () => {
    const encrypted = encryptSecret("test-access-token", key);

    expect(encrypted).toMatch(/^v1:/);
    expect(encrypted).not.toContain("test-access-token");
    expect(decryptSecret(encrypted, key)).toBe("test-access-token");
  });

  it("uses a fresh IV for each encryption", () => {
    const first = encryptSecret("same-secret", key);
    const second = encryptSecret("same-secret", key);

    expect(first).not.toBe(second);
    expect(decryptSecret(first, key)).toBe("same-secret");
    expect(decryptSecret(second, key)).toBe("same-secret");
  });

  it("does not decrypt with the wrong key", () => {
    const encrypted = encryptSecret("test-refresh-token", key);
    const wrongKey = Buffer.alloc(32, 8);

    expect(() => decryptSecret(encrypted, wrongKey)).toThrow(SecretDecryptionError);
  });

  it("rejects malformed payloads safely", () => {
    expect(() => decryptSecret("v1:not-valid", key)).toThrow(SecretDecryptionError);
  });
});

describe("redactSecrets", () => {
  it("redacts nested sensitive object keys", () => {
    const input = {
      access_token: "access-123",
      nested: {
        refreshToken: "refresh-123",
        clientSecret: "client-123",
        authorization_code: "code-123",
        safe: "visible"
      },
      list: [{ Cookie: "session=secret" }]
    };

    const redacted = redactSecrets(input);

    expect(redacted).toEqual({
      access_token: "[REDACTED]",
      nested: {
        refreshToken: "[REDACTED]",
        clientSecret: "[REDACTED]",
        authorization_code: "[REDACTED]",
        safe: "visible"
      },
      list: [{ Cookie: "[REDACTED]" }]
    });
  });

  it("redacts bearer tokens in strings", () => {
    expect(redactSecrets("Authorization: Bearer ghp_secretToken123")).toBe("Authorization: Bearer [REDACTED]");
  });

  it("does not mutate input objects", () => {
    const input = {
      authorization: "Bearer secret",
      nested: {
        refresh_token: "refresh-123"
      }
    };

    const redacted = redactSecrets(input);

    expect(redacted).not.toBe(input);
    expect(redacted.nested).not.toBe(input.nested);
    expect(input.authorization).toBe("Bearer secret");
    expect(input.nested.refresh_token).toBe("refresh-123");
  });
});

describe("fingerprintSecret", () => {
  it("returns an 8-character hex fingerprint", () => {
    const fingerprint = fingerprintSecret("super-secret-token");

    expect(fingerprint).toMatch(/^[a-f0-9]{8}$/);
    expect(fingerprint).not.toContain("super-secret-token");
  });
});

describe("safeEqual", () => {
  it("returns true for identical strings", () => {
    expect(safeEqual("webhook-verify-token", "webhook-verify-token")).toBe(true);
  });

  it("returns false for different strings or lengths", () => {
    expect(safeEqual("webhook-verify-token", "webhook-verify-tokem")).toBe(false);
    expect(safeEqual("short", "longer-value")).toBe(false);
  });
});

