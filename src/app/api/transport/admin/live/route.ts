import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { jsonError, jsonNoStore } from "@/lib/transport/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const { searchParams } = new URL(request.url);
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const category = (searchParams.get("category") ?? "").trim();
  const district = (searchParams.get("district") ?? "").trim();
  const query = (searchParams.get("q") ?? "").trim().slice(0, 80);

  const { data, error } = await supabase.rpc("transport_admin_live_map", {
    p_category_id: uuidPattern.test(category) ? category : null,
    p_district_id: uuidPattern.test(district) ? district : null,
    p_query: query || null,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "Live fleet data could not be loaded."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
