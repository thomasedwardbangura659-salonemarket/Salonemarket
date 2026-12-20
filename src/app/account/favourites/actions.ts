"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth";
import { isMissingRelationError } from "@/lib/db-errors";
import { hasAcceptedCurrentPolicies } from "@/lib/policy-check";

export type ToggleFavouriteResult =
  | { ok: true; favourited: boolean }
  | {
      ok: false;
      code: "unauthenticated" | "invalid" | "unavailable" | "unavailable-listing" | "error";
      message: string;
    };

const UNAVAILABLE_MESSAGE =
  "Favourites are not available right now. Please try again later.";
const GENERIC_ERROR_MESSAGE =
  "We could not update your favourites right now. Please try again later.";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function toggleFavouriteAction(
  listingId: string
): Promise<ToggleFavouriteResult> {
  const { supabase, user } = await getSessionUser();
  if (!supabase) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE_MESSAGE };
  }
  if (!user) {
    return {
      ok: false,
      code: "unauthenticated",
      message: "Sign in to save products to your favourites.",
    };
  }

  const policyCheck = await hasAcceptedCurrentPolicies(supabase, user.id);
  if (policyCheck.backendAvailable && !policyCheck.accepted) {
    return {
      ok: false,
      code: "unauthenticated",
      message:
        "Please accept the Terms & Conditions and Privacy Policy before saving favourites.",
    };
  }

  const cleanId = typeof listingId === "string" ? listingId.trim() : "";
  if (!UUID_PATTERN.test(cleanId)) {
    return {
      ok: false,
      code: "invalid",
      message: "This product cannot be saved right now.",
    };
  }

  const existing = await supabase
    .from("favourites")
    .select("id")
    .eq("user_id", user.id)
    .eq("listing_id", cleanId)
    .maybeSingle();

  if (existing.error) {
    return {
      ok: false,
      code: isMissingRelationError(existing.error.code)
        ? "unavailable"
        : "error",
      message: isMissingRelationError(existing.error.code)
        ? UNAVAILABLE_MESSAGE
        : GENERIC_ERROR_MESSAGE,
    };
  }

  if (existing.data) {
    const removed = await supabase
      .from("favourites")
      .delete()
      .eq("user_id", user.id)
      .eq("listing_id", cleanId);
    if (removed.error) {
      return { ok: false, code: "error", message: GENERIC_ERROR_MESSAGE };
    }
    revalidatePath("/account/favourites");
    return { ok: true, favourited: false };
  }

  const inserted = await supabase
    .from("favourites")
    .insert({ user_id: user.id, listing_id: cleanId });

  if (inserted.error) {
    const code = inserted.error.code;
    if (code === "23505") {
      revalidatePath("/account/favourites");
      return { ok: true, favourited: true };
    }
    if (isMissingRelationError(code)) {
      return { ok: false, code: "unavailable", message: UNAVAILABLE_MESSAGE };
    }
    if (code === "42501" || code === "23503") {
      return {
        ok: false,
        code: "unavailable-listing",
        message: "This product is no longer available to save.",
      };
    }
    return { ok: false, code: "error", message: GENERIC_ERROR_MESSAGE };
  }

  revalidatePath("/account/favourites");
  return { ok: true, favourited: true };
}
