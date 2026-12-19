import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { normalizePhoneToE164 } from "@/lib/transport/phone";
import {
  asTrimmedString,
  isUuidString,
  jsonError,
  jsonNoStore,
  readJsonObject,
} from "@/lib/transport/server";
import { isDriverDocumentPath } from "@/lib/transport/storage";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const { data: userData, error: userError } = await supabase.auth.getUser();
  const user = userData?.user ?? null;
  if (userError || !user) {
    return jsonError("Sign in to register as a driver.", 401);
  }

  const body = await readJsonObject(request);
  if (!body) return jsonError("Driver registration details are required.", 400);

  const fullName = asTrimmedString(body.full_name, 120);
  const rawPhone = asTrimmedString(body.whatsapp_phone, 40);
  const phone = normalizePhoneToE164(rawPhone);
  const address = asTrimmedString(body.residential_address, 240);
  const districtId = body.district_id;
  const categoryId = body.category_id;
  const registrationNumber = asTrimmedString(body.registration_number, 32);
  const description = asTrimmedString(body.vehicle_description, 300);
  const vehiclePhotoPath = typeof body.vehicle_photo_path === "string" ? body.vehicle_photo_path : "";
  const facePhotoPath = typeof body.face_photo_path === "string" ? body.face_photo_path : "";

  if (fullName.length < 2) return jsonError("Enter your full name.", 400);
  if (!phone) {
    return jsonError(
      "Enter your WhatsApp number, for example 076 123 456 or +232 76 123 456.",
      400
    );
  }
  if (address.length < 3) return jsonError("Enter your residential address.", 400);
  if (!isUuidString(districtId)) return jsonError("Choose your district.", 400);
  if (!isUuidString(categoryId)) return jsonError("Choose an available vehicle category.", 400);
  if (!registrationNumber) {
    return jsonError("Enter your vehicle registration number, for example SL 1234.", 400);
  }
  if (!isDriverDocumentPath(vehiclePhotoPath, user.id)) {
    return jsonError("Upload the vehicle photograph from your own account.", 400);
  }
  if (!isDriverDocumentPath(facePhotoPath, user.id)) {
    return jsonError("Take your face verification photograph from your own account.", 400);
  }

  const { data, error } = await supabase.rpc("transport_register_driver", {
    p_full_name: fullName,
    p_whatsapp_phone: phone,
    p_residential_address: address,
    p_district_id: districtId,
    p_category_id: categoryId,
    p_registration_number: registrationNumber,
    p_vehicle_description: description || null,
    p_vehicle_photo_path: vehiclePhotoPath,
    p_face_photo_path: facePhotoPath,
  });

  if (error) {
    return jsonError(
      transportErrorMessage(error, "Your driver registration could not be submitted."),
      transportErrorStatus(error)
    );
  }

  return jsonNoStore({
    ok: true,
    ...(data as Record<string, unknown> | null),
    message: "Driver registration submitted. Your face photograph is now waiting for administrator verification.",
  });
}
