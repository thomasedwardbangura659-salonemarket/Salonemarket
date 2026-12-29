import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  randomInt,
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";

function deriveScrypt(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

function encryptionKey(): Buffer {
  const raw = process.env.CITYMARKET_DELIVERY_NIN_KEY?.trim();
  if (!raw) throw new Error("DELIVERY_NIN_ENCRYPTION_NOT_CONFIGURED");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("DELIVERY_NIN_ENCRYPTION_NOT_CONFIGURED");
  return key;
}

export function encryptNin(nin: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(nin, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

export function hashActivationCode(code: string): string {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

export function generateActivationCode(): string {
  return randomBytes(18).toString("base64url").toUpperCase();
}

export async function hashAgentPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await deriveScrypt(password, salt);
  return `scrypt$32768$8$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyAgentPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt" || parts[1] !== "32768" || parts[2] !== "8" || parts[3] !== "1") return false;
  try {
    const salt = Buffer.from(parts[4], "base64url");
    const expected = Buffer.from(parts[5], "base64url");
    if (salt.length !== 16 || expected.length !== 64) return false;
    const actual = await deriveScrypt(password, salt);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function deliveryPinKey(): Buffer {
  const raw = process.env.CITYMARKET_DELIVERY_PIN_KEY?.trim();
  if (!raw) throw new Error("DELIVERY_PIN_ENCRYPTION_NOT_CONFIGURED");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("DELIVERY_PIN_ENCRYPTION_NOT_CONFIGURED");
  return key;
}

export function generateDeliveryPin(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

// A plain SHA-256 hash of a six-digit PIN is cheaply brute-forceable if the
// database is exposed. Keyed HMAC prevents offline guessing without the secret.
export function hashDeliveryPin(pin: string): string {
  return createHmac("sha256", deliveryPinKey()).update(pin, "utf8").digest("hex");
}

export function encryptDeliveryPin(pin: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deliveryPinKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(pin, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptDeliveryPin(payload: Uint8Array): string {
  const bytes = Buffer.from(payload);
  if (bytes.length < 29 || bytes.length > 128) throw new Error("INVALID_DELIVERY_PIN_CIPHERTEXT");
  const decipher = createDecipheriv("aes-256-gcm", deliveryPinKey(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}
