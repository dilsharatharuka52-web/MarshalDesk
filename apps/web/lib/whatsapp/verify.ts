import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_PREFIX = "sha256=";
const SHA256_HEX = /^[0-9a-f]{64}$/i;

/**
 * Verifies Meta's `X-Hub-Signature-256`: an HMAC-SHA256 of the raw request body
 * keyed with the app secret. Compares in constant time and rejects malformed
 * headers before touching the secret, so a forged webhook can't be replayed.
 */
export function verifyMetaSignature(
  rawBody: string,
  signature: string | null,
  appSecret: string,
): boolean {
  if (!signature || !signature.startsWith(SIGNATURE_PREFIX)) return false;
  const receivedHex = signature.slice(SIGNATURE_PREFIX.length);
  if (!SHA256_HEX.test(receivedHex)) return false;
  const received = Buffer.from(receivedHex, "hex");
  const expected = createHmac("sha256", appSecret)
    .update(rawBody, "utf8")
    .digest();
  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
}

/** Constant-time string comparison for the webhook verification token. */
export function secureEquals(received: string, expected: string): boolean {
  const a = Buffer.from(received, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
