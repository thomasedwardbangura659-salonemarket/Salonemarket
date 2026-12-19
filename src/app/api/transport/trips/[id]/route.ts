import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import {
  driverHashFromRequest,
  isUuidString,
  jsonError,
  jsonNoStore,
} from "@/lib/transport/server";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isUuidString(id)) return jsonError("Trip not found.", 404);

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const hash = driverHashFromRequest(request);
  const { data, error } = await supabase.rpc("transport_trip_detail", {
    p_trip_id: id,
    p_token_hash: hash,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "Trip could not be loaded."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
