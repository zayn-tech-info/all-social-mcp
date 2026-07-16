import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

const encryptionVersion = "v1";
const algorithm = "aes-256-gcm";
const keyBytes = 32;
const ivBytes = 12;
const authTagBytes = 16;
const redactedValue = "[REDACTED]";

const sensitiveKeys = new Set([
  "access_token",
  "accessToken",
  "refresh_token",
  "refreshToken",
  "client_secret",
  "clientSecret",
  "authorization_code",
  "authorizationCode",
  "authorization",
  "Authorization",
  "cookie",
  "Cookie",
  "cookies",
  "Cookies"
]);

export class EncryptionKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EncryptionKeyError";
  }
}

export class SecretDecryptionError extends Error {
  constructor(message = "Unable to decrypt secret.") {
    super(message);
    this.name = "SecretDecryptionError";
  }
}

export function validateEncryptionKey(key: string | undefined): Buffer {
  if (!key) {
    throw new EncryptionKeyError("TOKEN_ENCRYPTION_KEY is required.");
  }

  if (!isBase64(key)) {
    throw new EncryptionKeyError("TOKEN_ENCRYPTION_KEY must be base64 encoded.");
  }

  const decoded = Buffer.from(key, "base64");

  if (decoded.length !== keyBytes) {
    throw new EncryptionKeyError("TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  }

  return decoded;
}

export function loadEncryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  return validateEncryptionKey(env.TOKEN_ENCRYPTION_KEY);
}

export function encryptSecret(secret: string, key: Buffer): string {
  assertKeyBuffer(key);

  const iv = randomBytes(ivBytes);
  const cipher = createCipheriv(algorithm, key, iv, { authTagLength: authTagBytes });
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    encryptionVersion,
    iv.toString("base64"),
    authTag.toString("base64"),
    ciphertext.toString("base64")
  ].join(":");
}

export function decryptSecret(encryptedSecret: string, key: Buffer): string {
  assertKeyBuffer(key);

  const parts = encryptedSecret.split(":");

  if (parts.length !== 4 || parts[0] !== encryptionVersion) {
    throw new SecretDecryptionError("Encrypted secret payload is not supported.");
  }

  const [, ivBase64, authTagBase64, ciphertextBase64] = parts;

  try {
    const iv = Buffer.from(ivBase64, "base64");
    const authTag = Buffer.from(authTagBase64, "base64");
    const ciphertext = Buffer.from(ciphertextBase64, "base64");

    if (iv.length !== ivBytes || authTag.length !== authTagBytes || ciphertext.length === 0) {
      throw new SecretDecryptionError("Encrypted secret payload is malformed.");
    }

    const decipher = createDecipheriv(algorithm, key, iv, { authTagLength: authTagBytes });
    decipher.setAuthTag(authTag);

    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch (error) {
    if (error instanceof SecretDecryptionError) {
      throw error;
    }

    throw new SecretDecryptionError();
  }
}

export function fingerprintSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex").slice(0, 8);
}

export function redactSecrets<T>(value: T): T {
  return redactValue(value) as T;
}

function redactValue(value: unknown): unknown {
  if (typeof value === "string") {
    return redactString(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item));
  }

  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [
        key,
        sensitiveKeys.has(key) ? redactedValue : redactValue(nestedValue)
      ])
    );
  }

  return value;
}

function redactString(value: string): string {
  return value.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${redactedValue}`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Object.prototype.toString.call(value) === "[object Object]";
}

function isBase64(value: string): boolean {
  if (value.trim() !== value || value.length === 0) {
    return false;
  }

  try {
    const decoded = Buffer.from(value, "base64");
    const normalizedInput = value.replace(/=+$/, "");
    const normalizedOutput = decoded.toString("base64").replace(/=+$/, "");

    return decoded.length > 0 && timingSafeStringEqual(normalizedInput, normalizedOutput);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const aBuffer = Buffer.from(a);
  const bBuffer = Buffer.from(b);

  return aBuffer.length === bBuffer.length && timingSafeEqual(aBuffer, bBuffer);
}

/** Constant-time string compare for secrets (tokens, signatures). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeStringEqual(a, b);
}

function assertKeyBuffer(key: Buffer): void {
  if (!Buffer.isBuffer(key) || key.length !== keyBytes) {
    throw new EncryptionKeyError("Encryption key must be a 32-byte Buffer.");
  }
}

