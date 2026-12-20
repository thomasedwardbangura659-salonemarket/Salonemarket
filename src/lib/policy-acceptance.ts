import { cookies } from "next/headers";
import { cache } from "react";
import { getSessionUser } from "@/lib/auth";
import {
  POLICY_REVISION,
  POLICY_VISITOR_COOKIE,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/lib/policies";
import {
  getVisitorPolicyState,
  hasAcceptedCurrentPolicies,
} from "@/lib/policy-check";

export type PolicyAcceptanceState = {
  required: boolean;
  mode: "user" | "visitor";
  termsVersion: string;
  privacyVersion: string;
  policyRevision: string;
  acceptedAt: string | null;
  backendAvailable: boolean;
};

function baseState(): Omit<
  PolicyAcceptanceState,
  "required" | "mode" | "acceptedAt" | "backendAvailable"
> {
  return {
    termsVersion: TERMS_VERSION,
    privacyVersion: PRIVACY_VERSION,
    policyRevision: POLICY_REVISION,
  };
}

export const getPolicyAcceptanceState = cache(
  async (): Promise<PolicyAcceptanceState> => {
    const { supabase, user } = await getSessionUser();
    if (!supabase) {
      return {
        ...baseState(),
        required: false,
        mode: "visitor",
        acceptedAt: null,
        backendAvailable: false,
      };
    }

    if (user) {
      const check = await hasAcceptedCurrentPolicies(supabase, user.id);
      return {
        ...baseState(),
        required: check.backendAvailable && !check.accepted,
        mode: "user",
        acceptedAt: check.acceptedAt,
        backendAvailable: check.backendAvailable,
      };
    }

    const cookieStore = await cookies();
    const token = cookieStore.get(POLICY_VISITOR_COOKIE)?.value ?? null;
    const check = await getVisitorPolicyState(supabase, token);
    return {
      ...baseState(),
      required: check.backendAvailable && !check.accepted,
      mode: "visitor",
      acceptedAt: check.acceptedAt,
      backendAvailable: check.backendAvailable,
    };
  }
);
