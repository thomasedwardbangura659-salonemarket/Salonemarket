import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { jsonError, jsonNoStore, isUuidString } from "@/lib/transport/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError("Sign in as a founder to view location history.", 401);

  const { data: founder } = await supabase.rpc("is_founder");
  if (founder !== true) {
    return jsonError("Only marketplace founders can manage transport.", 403);
  }

  const { searchParams } = new URL(request.url);
  const driverId = (searchParams.get("driver_id") ?? "").trim();
  if (!isUuidString(driverId)) {
    return jsonError("Choose a driver to view location history.", 400);
  }

  const limitRaw = Number((searchParams.get("limit") ?? "").trim());
  const limit =
    Number.isInteger(limitRaw) && limitRaw >= 1 && limitRaw <= 500 ? limitRaw : 200;

  const { data, error } = await supabase.rpc("transport_admin_location_history", {
    p_driver_id: driverId,
    p_limit: limit,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "Location history could not be loaded."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
