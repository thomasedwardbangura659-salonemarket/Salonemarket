"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import BrandMark from "@/components/layout/BrandMark";
import { acceptPoliciesAction } from "@/app/accept-policies/actions";
import {
  POLICY_EFFECTIVE_LABEL,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/lib/policies";

type PolicyAcceptanceScreenProps = {
  mode: "user" | "visitor";
  redirectTo?: string | null;
};

export default function PolicyAcceptanceScreen({
  mode,
  redirectTo = null,
}: PolicyAcceptanceScreenProps) {
  const router = useRouter();
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);

  async function handleAccept() {
    if (!consent || pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await acceptPoliciesAction(true);
      if (result.status === "success") {
        if (redirectTo) router.replace(redirectTo);
        router.refresh();
        return;
      }
      setError(result.message);
    } catch {
      setError(
        "We could not save your acceptance right now. Please try again."
      );
    } finally {
      setPending(false);
    }
  }

  function handleLeave() {
    try {
      window.location.replace("about:blank");
    } catch {
      window.location.href = "about:blank";
    }
  }

  return (
    <div className="w-full max-w-xl rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-8">
      <BrandMark className="mb-5 h-12 w-auto" priority />

      <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
        Before you continue
      </p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
        Welcome to CTMarket
      </h1>
      <p className="mt-3 text-base leading-relaxed text-muted">
        CTMarket is a marketplace for buying and selling across Sierra Leone.
        Before you browse products, place orders, sell, advertise or use other
        marketplace features, please read and accept our Terms &amp; Conditions
        and Privacy Policy.
      </p>

      <div className="mt-5 space-y-3">
        <div className="rounded-xl border border-border bg-gray-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Terms &amp; Conditions</h2>
            <span className="text-xs text-muted">Version {TERMS_VERSION}</span>
          </div>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            The rules for using CTMarket, including seller and buyer
            responsibilities, WhatsApp direct ordering, payments, delivery and
            complaints.
          </p>
          <Link
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text underline-offset-2 hover:text-primary-text-hover hover:underline"
          >
            Read the full Terms &amp; Conditions →
          </Link>
        </div>

        <div className="rounded-xl border border-border bg-gray-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Privacy Policy</h2>
            <span className="text-xs text-muted">
              Version {PRIVACY_VERSION}
            </span>
          </div>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            What personal information CTMarket collects, why we collect it, how
            seller contact details and WhatsApp enquiries work, and how seller
            verification photos are protected.
          </p>
          <Link
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text underline-offset-2 hover:text-primary-text-hover hover:underline"
          >
            Read the full Privacy Policy →
          </Link>
        </div>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-muted">
        The links open in a new tab so you do not lose your place. Policies
        effective {POLICY_EFFECTIVE_LABEL}.
      </p>

      {declined ? (
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
          <p className="font-semibold">
            You have not accepted the Terms &amp; Conditions and Privacy
            Policy.
          </p>
          <p className="mt-1">
            Without accepting, you cannot use CTMarket&apos;s marketplace
            features. You can review the documents again, or leave the site.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => setDeclined(false)}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl bg-primary px-5 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              Review documents again
            </button>
            <button
              type="button"
              onClick={handleLeave}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl border border-border bg-white px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Leave site
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          <label
            htmlFor="policy-acceptance-consent"
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-white p-4 text-sm leading-relaxed text-foreground transition-colors hover:border-primary/40"
          >
            <input
              id="policy-acceptance-consent"
              type="checkbox"
              checked={consent}
              onChange={(event) => {
                setConsent(event.target.checked);
                if (error) setError(null);
              }}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-primary,#f97316)]"
            />
            <span>
              I have read and accept the{" "}
              <span className="font-semibold">Terms &amp; Conditions</span> and
              the <span className="font-semibold">Privacy Policy</span>.
            </span>
          </label>

          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-700"
            >
              {error}
            </div>
          ) : null}

          <button
            type="button"
            onClick={handleAccept}
            disabled={!consent || pending}
            className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? "Saving your acceptance…" : "Accept and Continue"}
          </button>
          <button
            type="button"
            onClick={() => {
              setDeclined(true);
              setError(null);
            }}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
          >
            Decline
          </button>

          <p className="text-center text-xs leading-relaxed text-muted">
            {mode === "user"
              ? "Your acceptance is saved securely against your CTMarket account."
              : "Your acceptance is remembered securely on this device. You can also sign in to save it to your account."}
          </p>
        </div>
      )}
    </div>
  );
}
