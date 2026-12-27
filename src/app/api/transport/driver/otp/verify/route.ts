import type { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { normalizePhoneToE164 } from "@/lib/transport/phone";
import {
  asTrimmedString,
  jsonError,
  jsonNoStore,
  readJsonObject,
} from "@/lib/transport/server";
import {
  DRIVER_SESSION_COOKIE,
  driverCookieOptions,
  generateDriverSessionToken,
  hashDriverSessionToken,
} from "@/lib/transport/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const body = await readJsonObject(request);
  if (!body) return jsonError("Enter the verification code.", 400);

  const rawPhone = asTrimmedString(body.phone, 40);
  const phone = normalizePhoneToE164(rawPhone) ?? rawPhone;
  const code = asTrimmedString(body.code, 10);
  if (!phone) return jsonError("Enter your registered WhatsApp number.", 400);
  if (!/^[0-9]{6}$/.test(code)) {
    return jsonError("Enter the 6-digit verification code.", 400);
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) return jsonError("Secure driver verification is not configured on the server.", 503);

  const sessionToken = generateDriverSessionToken();
  const tokenHash = hashDriverSessionToken(sessionToken);
  const { data, error } = await supabase.rpc("transport_otp_verify", {
    p_phone: phone,
    p_code: code,
    p_session_token_hash: tokenHash,
  });

  if (error) {
    const status = transportErrorStatus(error) === 500 ? 400 : transportErrorStatus(error);
    return jsonError(
      transportErrorMessage(error, "Invalid or expired verification code."),
      status
    );
  }

  const payload = data as {
    ok?: boolean;
    error?: string;
    message?: string;
    attempts_remaining?: number;
    driver_id?: string;
    full_name?: string;
    status?: string;
    expires_at?: string;
  } | null;

  if (!payload?.ok) {
    return jsonError(
      payload?.message ?? "Invalid or expired verification code.",
      400,
      {
        code: payload?.error ?? "invalid_code",
        attempts_remaining: payload?.attempts_remaining,
      }
    );
  }

  const expiresMs = payload.expires_at ? Date.parse(payload.expires_at) : NaN;
  const maxAgeSeconds = Number.isFinite(expiresMs)
    ? Math.max(60, Math.min(90 * 86400, Math.round((expiresMs - Date.now()) / 1000)))
    : 30 * 86400;

  const response = jsonNoStore({
    ok: true,
    driver_id: payload.driver_id,
    full_name: payload.full_name,
    status: payload.status,
    expires_at: payload.expires_at,
  });
  response.cookies.set(DRIVER_SESSION_COOKIE, sessionToken, driverCookieOptions(maxAgeSeconds));
  return response;
}
