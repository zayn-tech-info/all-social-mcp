import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function generateOAuthState() {
  return randomBytes(32).toString("base64url");
}

export function hashOAuthState(state: string) {
  return createHash("sha256").update(state).digest("hex");
}

export function verifyOAuthState(state: string, expectedHash: string) {
  const actual = Buffer.from(hashOAuthState(state));
  const expected = Buffer.from(expectedHash);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

