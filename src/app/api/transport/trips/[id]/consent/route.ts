import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import {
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

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError("Sign in to share your location.", 401);

  const body = await readJsonObject(request);
  if (!body || typeof body.granted !== "boolean") {
    return jsonError("Choose whether to share your location.", 400);
  }

  const { data, error } = await supabase.rpc("transport_set_passenger_location_consent", {
    p_trip_id: id,
    p_granted: body.granted,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "Your location sharing setting could not be saved."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
