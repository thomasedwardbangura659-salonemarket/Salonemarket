import { getSessionUser } from "@/lib/auth";
import { buildHeaderNavModel } from "@/lib/navigation";
import {
  effectiveOnboardingStatus,
  type OnboardingStatus,
} from "@/lib/seller-onboarding";
import type { VerificationStatus } from "@/lib/account-types";
import HeaderClient from "./HeaderClient";

export default async function Header() {
  const { supabase, user } = await getSessionUser();

  let sellerStatus: OnboardingStatus | null = null;
  if (supabase && user) {
    const { data } = await supabase
      .from("seller_profiles")
      .select("onboarding_status, verification_status")
      .eq("user_id", user.id)
      .maybeSingle();
    if (data) {
      const row = data as {
        onboarding_status?: string | null;
        verification_status?: VerificationStatus | null;
      };
      sellerStatus = effectiveOnboardingStatus({
        onboarding_status: row.onboarding_status,
        verification_status: row.verification_status ?? "pending",
      });
    }
  }

  const metadataName =
    user && typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "";

  const model = buildHeaderNavModel({
    user: user
      ? {
          displayName: metadataName || user.email || "",
          email: user.email ?? "",
        }
      : null,
    sellerStatus,
  });

  return <HeaderClient model={model} />;
}
