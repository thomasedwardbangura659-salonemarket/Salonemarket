import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/lib/policies";

export type PolicyAcceptanceCheck = {
  accepted: boolean;
  backendAvailable: boolean;
  acceptedAt: string | null;
};

function isPolicyBackendMissingError(code: string | undefined): boolean {
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42883" ||
    code === "PGRST202"
  );
}

/**
 * Checks whether a signed-in user has an accepted record for the current
 * policy versions. Acceptance rows are only written by the
 * accept_current_policies RPC, so this is a read-only check.
 */
export async function hasAcceptedCurrentPolicies(
  supabase: SupabaseClient,
  userId: string
): Promise<PolicyAcceptanceCheck> {
  const { data, error } = await supabase
    .from("policy_acceptances")
    .select("accepted_at")
    .eq("user_id", userId)
    .eq("terms_version", TERMS_VERSION)
    .eq("privacy_version", PRIVACY_VERSION)
    .eq("acceptance_status", "accepted")
    .limit(1);

  if (error) {
    if (isPolicyBackendMissingError(error.code)) {
      return { accepted: true, backendAvailable: false, acceptedAt: null };
    }
    // A transient lookup failure must not lock users out of the marketplace.
    return { accepted: true, backendAvailable: false, acceptedAt: null };
  }

  const row = (data ?? [])[0] as { accepted_at?: string | null } | undefined;
  if (row?.accepted_at) {
    return { accepted: true, backendAvailable: true, acceptedAt: row.accepted_at };
  }
  return { accepted: false, backendAvailable: true, acceptedAt: null };
}

export type VisitorPolicyCheck = {
  accepted: boolean;
  backendAvailable: boolean;
  acceptedAt: string | null;
};

export async function getVisitorPolicyState(
  supabase: SupabaseClient,
  token: string | null | undefined
): Promise<VisitorPolicyCheck> {
  if (!token) {
    return { accepted: false, backendAvailable: true, acceptedAt: null };
  }
  if (token.length > 200) {
    return { accepted: false, backendAvailable: true, acceptedAt: null };
  }
  const { data, error } = await supabase.rpc("visitor_policy_acceptance_status", {
    p_token: token,
  });
  if (error) {
    if (isPolicyBackendMissingError(error.code)) {
      return { accepted: true, backendAvailable: false, acceptedAt: null };
    }
    return { accepted: false, backendAvailable: false, acceptedAt: null };
  }
  const row = (Array.isArray(data) ? data[0] : null) as
    | { valid?: boolean; accepted_at?: string | null }
    | null
    | undefined;
  if (row?.valid === true) {
    return {
      accepted: true,
      backendAvailable: true,
      acceptedAt: row.accepted_at ?? null,
    };
  }
  return { accepted: false, backendAvailable: true, acceptedAt: null };
}
