import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import {
  asTrimmedString,
  driverHashFromRequest,
  isUuidString,
  jsonError,
  jsonNoStore,
  readJsonObject,
} from "@/lib/transport/server";

export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isUuidString(id)) return jsonError("Trip not found.", 404);

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const body = (await readJsonObject(request)) ?? {};
  const hash = driverHashFromRequest(request);
  const reason = asTrimmedString(body.reason, 300) || null;

  const { data, error } = await supabase.rpc("transport_cancel_trip", {
    p_trip_id: id,
    p_reason: reason,
    p_token_hash: hash,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "The trip could not be cancelled."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
