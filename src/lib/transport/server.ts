import { NextResponse, type NextRequest } from "next/server";
import { hashFromCookieValue, DRIVER_SESSION_COOKIE } from "./session";

export function jsonNoStore(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export function jsonError(message: string, status: number, extra?: Record<string, unknown>): NextResponse {
  return jsonNoStore({ ok: false, error: message, message, ...extra }, status);
}

export function driverHashFromRequest(request: NextRequest): string | null {
  const value = request.cookies.get(DRIVER_SESSION_COOKIE)?.value;
  return hashFromCookieValue(value);
}

export async function readJsonObject(
  request: NextRequest
): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function asNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function asTrimmedString(value: unknown, maxLength = 500): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

export function asIsoTimestampOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function isUuidString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

export const DRIVER_COOKIE_NAME = DRIVER_SESSION_COOKIE;
