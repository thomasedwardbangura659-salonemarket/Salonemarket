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
  generateOtpCode,
  generateOtpSalt,
  isOtpDevMode,
} from "@/lib/transport/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const body = await readJsonObject(request);
  if (!body) return jsonError("Enter your name and WhatsApp number.", 400);

  const fullName = asTrimmedString(body.full_name, 120);
  const rawPhone = asTrimmedString(body.phone, 40);
  if (fullName.length < 2) {
    return jsonError("Enter the full name you registered with.", 400);
  }
  const phone = normalizePhoneToE164(rawPhone);
  if (!phone) {
    return jsonError(
      "Enter a valid WhatsApp number, for example 076 123 456 or +232 76 123 456.",
      400
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) return jsonError("Secure driver verification is not configured on the server.", 503);
  if (process.env.NODE_ENV === "production" || !isOtpDevMode()) {
    return jsonError("Driver verification messages are not configured yet. Please contact CITYMarket support.", 503);
  }

  const code = generateOtpCode();
  const salt = generateOtpSalt();
  const { data, error } = await supabase.rpc("transport_otp_request", {
    p_full_name: fullName,
    p_phone: phone,
    p_code: code,
    p_salt: salt,
  });

  if (error) {
    return jsonError(
      transportErrorMessage(error, "A verification code could not be sent. Try again."),
      transportErrorStatus(error)
    );
  }

  const payload = data as { ok?: boolean; expires_at?: string; challenge_id?: string } | null;
  const response: Record<string, unknown> = {
    ok: true,
    message: "Verification code created.",
    expires_at: payload?.expires_at ?? null,
    phone,
  };
  if (isOtpDevMode()) {
    // Local development only: lets the developer complete the OTP journey
    // without an SMS/WhatsApp gateway. Never enabled in production.
    response.dev_code = code;
    response.dev_notice =
      "Development mode: no SMS was sent. Enter the code shown below.";
  }
  return jsonNoStore(response);
}
