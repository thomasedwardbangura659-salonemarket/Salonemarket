"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth";
import {
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";
import {
  POLICY_VISITOR_COOKIE,
  POLICY_VISITOR_COOKIE_MAX_AGE,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/lib/policies";

export type PolicyAcceptanceActionResult =
  | { status: "success"; acceptedAt: string | null }
  | { status: "error"; message: string };

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

const UNAVAILABLE_MESSAGE =
  "Policy acceptance is not available right now. Please try again later.";

export async function acceptPoliciesAction(
  consent: boolean
): Promise<PolicyAcceptanceActionResult> {
  if (consent !== true) {
    return {
      status: "error",
      message:
        "Tick the box to confirm you have read and accept the Terms & Conditions and Privacy Policy.",
    };
  }

  const { supabase, user } = await getSessionUser();
  if (!supabase) {
    return { status: "error", message: UNAVAILABLE_MESSAGE };
  }

  if (user) {
    const { data, error } = await supabase.rpc("accept_current_policies", {
      p_terms_version: TERMS_VERSION,
      p_privacy_version: PRIVACY_VERSION,
    });

    if (error) {
      if (
        isMissingFunctionError(error.code) ||
        isMissingRelationError(error.code)
      ) {
        return { status: "error", message: UNAVAILABLE_MESSAGE };
      }
      if (error.code === "22023") {
        return {
          status: "error",
          message:
            error.message ||
            "These policies have been updated. Refresh the page to review the latest versions.",
        };
      }
      if (error.code === "42501" || error.code === "PGRST301") {
        return {
          status: "error",
          message:
            error.message ||
            "Sign in again to accept the Terms & Conditions and Privacy Policy.",
        };
      }
      return {
        status: "error",
        message:
          "We could not save your acceptance right now. Please try again.",
      };
    }

    const row = (Array.isArray(data) ? data[0] : null) as
      | { accepted_at?: string | null }
      | null
      | undefined;

    revalidatePath("/", "layout");
    return { status: "success", acceptedAt: row?.accepted_at ?? null };
  }

  const { data, error } = await supabase.rpc("accept_policies_as_visitor", {
    p_terms_version: TERMS_VERSION,
    p_privacy_version: PRIVACY_VERSION,
  });

  if (error) {
    if (
      isMissingFunctionError(error.code) ||
      isMissingRelationError(error.code)
    ) {
      return { status: "error", message: UNAVAILABLE_MESSAGE };
    }
    if (error.code === "22023") {
      return {
        status: "error",
        message:
          error.message ||
          "These policies have been updated. Refresh the page to review the latest versions.",
      };
    }
    return {
      status: "error",
      message: "We could not save your acceptance right now. Please try again.",
    };
  }

  const row = (Array.isArray(data) ? data[0] : null) as
    | { visitor_token?: string; accepted_at?: string | null }
    | null
    | undefined;
  const token = row?.visitor_token ?? "";
  if (!TOKEN_PATTERN.test(token)) {
    return {
      status: "error",
      message: "We could not save your acceptance right now. Please try again.",
    };
  }

  const cookieStore = await cookies();
  cookieStore.set(POLICY_VISITOR_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: POLICY_VISITOR_COOKIE_MAX_AGE,
  });

  revalidatePath("/", "layout");
  return { status: "success", acceptedAt: row?.accepted_at ?? null };
}
