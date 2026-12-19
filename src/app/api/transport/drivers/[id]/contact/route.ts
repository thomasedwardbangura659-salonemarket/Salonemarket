import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildWhatsAppLink, isE164Phone } from "@/lib/transport/phone";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { jsonError, jsonNoStore, isUuidString } from "@/lib/transport/server";

export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isUuidString(id)) return jsonError("Driver not found.", 404);

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return jsonError("Sign in to see driver contact details.", 401);
  }

  const { data, error } = await supabase.rpc("transport_driver_contact", {
    p_driver_id: id,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "This driver is not available."),
      transportErrorStatus(error)
    );
  }

  const payload = data as {
    driver_id?: string;
    full_name?: string;
    whatsapp_phone?: string;
  } | null;
  if (!payload?.whatsapp_phone || !isE164Phone(payload.whatsapp_phone)) {
    return jsonError("This driver is not available.", 404);
  }

  return jsonNoStore({
    ok: true,
    driver_id: payload.driver_id,
    full_name: payload.full_name,
    whatsapp_url: buildWhatsAppLink(payload.whatsapp_phone),
  });
}
