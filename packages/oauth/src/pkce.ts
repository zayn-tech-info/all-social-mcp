import { createHash, randomBytes } from "node:crypto";

export function generatePkceVerifier() {
  return randomBytes(32).toString("base64url");
}

export function createPkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function createPkcePair() {
  const verifier = generatePkceVerifier();

  return {
    verifier,
    challenge: createPkceChallenge(verifier),
    method: "S256" as const
  };
}

