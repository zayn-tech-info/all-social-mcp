import { createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

export class JwtError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "JwtError";
    this.code = code;
  }
}

function requireJwtSecret(secret = process.env.JWT_SECRET): Uint8Array {
  const trimmed = secret?.trim();
  if (!trimmed) {
    throw new JwtError("JWT_SECRET_MISSING", "JWT_SECRET is required to issue or verify tokens.");
  }
  return new TextEncoder().encode(trimmed);
}

export async function issueUserJwt(
  userId: string,
  options?: { expiresInSeconds?: number; secret?: string }
): Promise<string> {
  const key = requireJwtSecret(options?.secret);
  const expiresInSeconds = options?.expiresInSeconds ?? 60 * 60;
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(key);
}

export async function verifyUserJwt(
  token: string,
  options?: { secret?: string }
): Promise<{ userId: string }> {
  try {
    const key = requireJwtSecret(options?.secret);
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    const userId = typeof payload.sub === "string" ? payload.sub.trim() : "";
    if (!userId) {
      throw new JwtError("JWT_INVALID", "Token is missing a subject (sub) claim.");
    }
    return { userId };
  } catch (error) {
    if (error instanceof JwtError) {
      throw error;
    }
    throw new JwtError("JWT_INVALID", "Token is invalid or expired.");
  }
}

export function parseBearerAuthorization(header: string | undefined): string | null {
  if (!header) {
    return null;
  }
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export function hashTokenFingerprint(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 16);
}
