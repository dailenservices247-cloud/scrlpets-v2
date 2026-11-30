import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const TOKEN_PREFIX = "enc:v1:";

function deriveKey(): Buffer {
  const secret =
    process.env.OAUTH_TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.SYNDICATION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";

  if (!secret) {
    const isProd =
      process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
    if (isProd) {
      throw new Error("oauth_token_encryption_key_missing");
    }
    return createHash("sha256")
      .update("scrlpets-dev-oauth-token-encryption-key")
      .digest();
  }

  return createHash("sha256").update(secret).digest();
}

/**
 * Encrypts sensitive OAuth access/refresh tokens at rest using AES-256-GCM.
 */
export function encryptOAuthToken(plaintext: string | null | undefined): string | null {
  if (plaintext == null || plaintext === "") return null;
  if (plaintext.startsWith(TOKEN_PREFIX)) return plaintext;

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${TOKEN_PREFIX}${iv.toString("base64url")}:${tag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

/**
 * Decrypts AES-256-GCM encoded OAuth tokens; returns legacy unprefixed rows untouched.
 */
export function decryptOAuthToken(stored: string | null | undefined): string | null {
  if (stored == null || stored === "") return null;
  if (!stored.startsWith(TOKEN_PREFIX)) return stored;

  const parts = stored.slice(TOKEN_PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("invalid_encrypted_token_format");
  }

  const [ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const ciphertext = Buffer.from(cipherB64, "base64url");

  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
    throw new Error("invalid_encrypted_token_payload");
  }

  const decipher = createDecipheriv("aes-256-gcm", deriveKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
