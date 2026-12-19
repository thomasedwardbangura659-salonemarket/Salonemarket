import { createHash, randomBytes, randomInt } from "node:crypto";

export const DRIVER_SESSION_COOKIE = "ctm_driver_session";
export const DRIVER_SESSION_DAYS_DEFAULT = 30;
export const DRIVER_TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

export function generateDriverSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashDriverSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isValidDriverTokenHash(value: unknown): value is string {
  return typeof value === "string" && DRIVER_TOKEN_HASH_PATTERN.test(value);
}

export function hashFromCookieValue(value: string | undefined | null): string | null {
  if (!value || typeof value !== "string") return null;
  if (!/^[0-9a-f]{64}$/.test(value)) return null;
  return hashDriverSessionToken(value);
}

export function driverCookieOptions(maxAgeSeconds = DRIVER_SESSION_DAYS_DEFAULT * 86400) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function generateOtpSalt(): string {
  return randomBytes(16).toString("hex");
}

export function isOtpDevMode(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.TRANSPORT_OTP_DEV_MODE === "1";
}
