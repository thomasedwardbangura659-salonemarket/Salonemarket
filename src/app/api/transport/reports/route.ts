import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import {
  asTrimmedString,
  isUuidString,
  jsonError,
  jsonNoStore,
  readJsonObject,
} from "@/lib/transport/server";

export const runtime = "nodejs";

const REPORT_CATEGORIES = new Set([
  "safety",
  "driver_behaviour",
  "passenger_behaviour",
  "vehicle",
  "fare",
  "other",
]);

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError("Sign in to report an incident.", 401);

  const body = await readJsonObject(request);
  if (!body) return jsonError("Report details are required.", 400);

  const category = asTrimmedString(body.category, 40);
  if (!REPORT_CATEGORIES.has(category)) {
    return jsonError("Choose what you are reporting.", 400);
  }
  const description = asTrimmedString(body.description, 1000);
  const tripId = isUuidString(body.tripId) ? body.tripId : null;
  const driverId = isUuidString(body.driverId) ? body.driverId : null;

  const { data, error } = await supabase.rpc("transport_create_report", {
    p_category: category,
    p_description: description,
    p_trip_id: tripId,
    p_driver_id: driverId,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "The report could not be submitted."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
