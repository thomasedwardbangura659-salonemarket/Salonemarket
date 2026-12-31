import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verify Monime's documented HMAC-SHA256 webhook signature.
 * The caller must pass the untouched raw request bytes, before JSON parsing.
 */
export function verifyMonimeWebhookSignature(rawBody, signatureHeader, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!(rawBody instanceof Uint8Array) || !signatureHeader || !secret) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((part) => {
      const [key, ...value] = part.split("=");
      return [key.trim(), value.join("=").trim()];
    }),
  );
  const timestampText = parts.t;
  const signatureText = parts.v1;
  if (!timestampText || !signatureText || !/^\d+$/.test(timestampText)) return false;
  const timestamp = Number(timestampText);
  if (!Number.isSafeInteger(timestamp) || nowSeconds - timestamp > 300 || timestamp - nowSeconds > 60) return false;

  let received;
  try {
    received = Buffer.from(signatureText, "base64");
  } catch {
    return false;
  }
  if (received.length !== 32) return false;

  const expected = createHmac("sha256", secret)
    .update(`${timestampText}_`)
    .update(rawBody)
    .digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}
