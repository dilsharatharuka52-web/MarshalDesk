import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;

/**
 * The dedicated key is preferred. Local/test setups that only have the Meta app
 * secret derive a key from it, so no extra env var is needed. Set
 * WHATSAPP_ENCRYPTION_KEY before connecting in production so the stored-token
 * key isn't tied to the app secret.
 */
function encryptionKey(): Buffer {
  const raw = process.env["WHATSAPP_ENCRYPTION_KEY"];
  if (raw) {
    const key = Buffer.from(raw, "base64");
    if (key.length !== KEY_BYTES) {
      throw new Error(
        "WHATSAPP_ENCRYPTION_KEY must be 32 bytes, base64-encoded",
      );
    }
    return key;
  }
  const appSecret = process.env["WHATSAPP_APP_SECRET"];
  if (appSecret) {
    return createHash("sha256")
      .update(`marshaldesk:whatsapp:${appSecret}`)
      .digest();
  }
  throw new Error(
    "Set WHATSAPP_ENCRYPTION_KEY (32-byte base64) or WHATSAPP_APP_SECRET",
  );
}

export function isEncryptionConfigured(): boolean {
  try {
    encryptionKey();
    return true;
  } catch {
    return false;
  }
}

/**
 * Encrypts a secret with AES-256-GCM, returning `v1:iv:tag:ciphertext` in
 * base64 parts. A fresh random IV per call means the same token encrypts
 * differently each time, and the auth tag rejects any tampering.
 */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

/** Reverses `encryptSecret`. Throws when the payload was tampered with. */
export function decryptSecret(payload: string): string {
  const [version, ivB64, tagB64, ciphertextB64] = payload.split(":");
  if (version !== VERSION || !ivB64 || !tagB64 || !ciphertextB64) {
    throw new Error("Unsupported encrypted secret");
  }
  const decipher = createDecipheriv(
    ALGORITHM,
    encryptionKey(),
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
