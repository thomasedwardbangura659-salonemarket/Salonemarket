import {
  verificationMeta,
  type VerificationStatus,
} from "@/lib/account-types";
import { isOnboardingStatus, onboardingMeta } from "@/lib/seller-onboarding";

export default function SellerStatusBadge({
  status,
  onboardingStatus,
}: {
  status: VerificationStatus;
  onboardingStatus?: string | null;
}) {
  const meta = isOnboardingStatus(onboardingStatus)
    ? onboardingMeta(onboardingStatus)
    : verificationMeta(status);

  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
