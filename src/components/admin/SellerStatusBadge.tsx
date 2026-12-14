import {
  verificationMeta,
  type VerificationStatus,
} from "@/lib/account-types";

export default function SellerStatusBadge({
  status,
}: {
  status: VerificationStatus;
}) {
  const meta = verificationMeta(status);

  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
