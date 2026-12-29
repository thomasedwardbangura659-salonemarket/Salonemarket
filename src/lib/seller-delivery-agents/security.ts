import "server-only";

import { createCipheriv, createHash, randomBytes, scryptSync } from "node:crypto";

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

export function hashAgentPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}
