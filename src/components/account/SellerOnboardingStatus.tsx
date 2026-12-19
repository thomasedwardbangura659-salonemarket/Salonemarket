import Link from "next/link";
import { formatAccountDate, type SellerProfile } from "@/lib/account-types";
import {
  onboardingMeta,
  onboardingWelcomeMessage,
  type SellerOnboardingProgress,
} from "@/lib/seller-onboarding";

const TONES: Record<
  SellerOnboardingProgress["status"],
  { section: string; heading: string; bar: string }
> = {
  incomplete: {
    section: "border-amber-200 bg-amber-50/70",
    heading: "text-amber-950",
    bar: "bg-amber-500",
  },
  approved: {
    section: "border-green-200 bg-green-50/70",
    heading: "text-green-950",
    bar: "bg-green-600",
  },
  suspended: {
    section: "border-gray-300 bg-gray-100",
    heading: "text-gray-900",
    bar: "bg-gray-500",
  },
  revoked: {
    section: "border-red-200 bg-red-50/70",
    heading: "text-red-950",
    bar: "bg-red-600",
  },
};

export default function SellerOnboardingStatus({
  progress,
  seller,
  showChecklists = true,
}: {
  progress: SellerOnboardingProgress;
  seller?: Partial<SellerProfile>;
  showChecklists?: boolean;
}) {
  const meta = onboardingMeta(progress.status);
  const tone = TONES[progress.status];
  const heading = onboardingWelcomeMessage(progress.status);
  const detailsRemaining = progress.outstanding.filter(
    (item) => item.group === "details"
  );
  const photoRemaining = progress.outstanding.filter(
    (item) => item.group === "photo"
  );
  const accountRemaining = progress.outstanding.filter(
    (item) => item.group === "account"
  );
  const submittedAt =
    seller?.onboarding_submitted_at ?? seller?.profile_photo_submitted_at;

  return (
    <section
      className={`rounded-xl border p-5 sm:p-6 ${tone.section}`}
      aria-label="Seller information status"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Seller information
          </p>
          <h2 className={`mt-1 text-lg font-bold tracking-tight ${tone.heading}`}>
            {heading}
          </h2>
        </div>
        <span
          className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${meta.className}`}
        >
          {meta.label}
        </span>
      </div>

      {progress.status === "incomplete" ? (
        <>
          <div className="mt-4">
            <div className="flex items-center justify-between gap-3 text-sm font-semibold">
              <span>Your seller information is {progress.percent}% complete.</span>
              <span className="text-xs font-medium text-muted">
                {progress.completed.length} of{" "}
                {progress.completed.length + progress.outstanding.length}{" "}
                steps done
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.percent}
              aria-label="Seller information completion"
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/80"
            >
              <div
                className={`h-full rounded-full transition-[width] ${tone.bar}`}
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>

          <ul className="mt-4 space-y-2 text-sm">
            {detailsRemaining.length > 0 ? (
              <li className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-foreground">
                  Add your seller details.
                </span>
                <Link
                  href="/account/seller#business-details"
                  className="inline-flex min-h-9 items-center font-semibold text-primary-text underline hover:text-primary-text-hover"
                >
                  {detailsRemaining.length}{" "}
                  {detailsRemaining.length === 1
                    ? "detail left"
                    : "details left"}{" "}
                  →
                </Link>
              </li>
            ) : null}
            {accountRemaining.length > 0 ? (
              <li className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-foreground">
                  Add a valid email address to your account.
                </span>
                <Link
                  href="/account/profile"
                  className="inline-flex min-h-9 items-center font-semibold text-primary-text underline hover:text-primary-text-hover"
                >
                  My profile →
                </Link>
              </li>
            ) : null}
            {photoRemaining.length > 0 ? (
              <li className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-foreground">
                  Take a live photo of yourself.
                </span>
                <Link
                  href="/account/seller#live-photo"
                  className="inline-flex min-h-9 items-center font-semibold text-primary-text underline hover:text-primary-text-hover"
                >
                  Open camera →
                </Link>
              </li>
            ) : null}
            <li className="text-foreground">
              Your products are saved privately for now. Buyers cannot see them
              yet.
            </li>
          </ul>

          <p className="mt-3 text-xs leading-relaxed text-amber-900/80">
            As soon as everything above is done, your seller account is approved
            automatically — no waiting for an admin. Approval only means your
            seller information is complete; it is not a legal identity check.
          </p>
        </>
      ) : null}

      {progress.status === "approved" ? (
        <div className="mt-3 space-y-1.5 text-sm text-green-900">
          <p>
            Your seller information is complete and your products are live for
            buyers. Ready products were published automatically; any product
            that does not follow our rules stays private until it is fixed.
          </p>
          {seller?.onboarding_approved_at || seller?.verified_at ? (
            <p className="text-xs text-green-800/80">
              Approved{" "}
              {formatAccountDate(
                seller.onboarding_approved_at ?? seller.verified_at ?? null
              )}
              {submittedAt
                ? ` · Submitted ${formatAccountDate(submittedAt)}`
                : ""}
            </p>
          ) : null}
          <p className="text-xs text-green-800/80">
            Approval means your seller details are complete; it is not a legal
            identity check.
          </p>
        </div>
      ) : null}

      {progress.status === "suspended" ? (
        <p className="mt-3 text-sm leading-relaxed text-gray-800">
          Your products are hidden from buyers and selling is paused while your
          account is suspended. Contact CTMarket support for help. If your
          account is turned back on, your products become visible again
          automatically.
        </p>
      ) : null}

      {progress.status === "revoked" ? (
        <p className="mt-3 text-sm leading-relaxed text-red-900">
          Your selling permission has been removed. Your products are hidden
          from buyers and selling is paused. Contact CTMarket support if you
          think this is a mistake.
        </p>
      ) : null}

      {showChecklists && progress.status === "incomplete" ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-border bg-white p-4">
            <h3 className="text-sm font-semibold">
              Done ({progress.completed.length})
            </h3>
            {progress.completed.length === 0 ? (
              <p className="mt-2 text-sm text-muted">
                Nothing done yet. Start with your seller details.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-sm">
                {progress.completed.map((item) => (
                  <li key={item.key} className="flex items-start gap-2">
                    <span aria-hidden className="text-green-700">
                      ✓
                    </span>
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-lg border border-border bg-white p-4">
            <h3 className="text-sm font-semibold">
              Still to do ({progress.outstanding.length})
            </h3>
            {progress.outstanding.length === 0 ? (
              <p className="mt-2 text-sm text-muted">
                Everything is done.
              </p>
            ) : (
              <ul className="mt-2 space-y-2.5 text-sm">
                {progress.outstanding.map((item) => (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      className="inline-flex min-h-9 items-center font-semibold text-primary-text hover:text-primary-text-hover"
                    >
                      {item.label} →
                    </Link>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      {item.hint}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
