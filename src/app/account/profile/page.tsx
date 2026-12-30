import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import ProfileForm from "@/components/account/ProfileForm";
import AccountClosureRequestForm from "@/components/account/AccountClosureRequestForm";
import {
  accountTypeLabel,
  formatAccountDate,
  type AccountType,
  type Profile,
} from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import { getPolicyAcceptanceState } from "@/lib/policy-acceptance";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/policies";
import {
  directorySlugsForIds,
  getLocationDirectory,
} from "@/lib/marketplace";

export const metadata: Metadata = {
  title: "Profile — CITYMarket",
  description: "Manage your CITYMarket profile details.",
};

export default async function ProfilePage() {
  const { supabase, user } = await requireUser();

  const [{ data: profileData, error }, directory, policyState, closureResult] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    getLocationDirectory(),
    getPolicyAcceptanceState(),
    supabase
      .from("account_closure_requests")
      .select("id, status, requested_at")
      .eq("user_id", user.id)
      .eq("status", "pending")
      .maybeSingle(),
  ]);

  const profile = (profileData ?? null) as Profile | null;
  const locationSlugs = directorySlugsForIds(
    directory,
    profile?.district_id,
    profile?.locality_id
  );
  const metadata = user.user_metadata ?? {};
  const metadataName =
    typeof metadata.full_name === "string" ? metadata.full_name : "";
  const metadataPhone =
    typeof metadata.phone === "string" ? metadata.phone : "";
  const metadataAccountType: AccountType =
    metadata.account_type === "seller" ? "seller" : "customer";

  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <h2 className="text-base font-semibold">Profile details</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Keep your contact information up to date so buyers and support can
          reach you.
        </p>

        {error?.code === "42P01" ? (
          <FormAlert tone="warning">
            Saving is not available right now. Please try again later.
          </FormAlert>
        ) : null}

        <div className="mt-5">
          <ProfileForm
            email={user.email ?? ""}
            defaultName={profile?.full_name || metadataName}
            defaultPhone={profile?.phone || metadataPhone}
            locations={directory.districts}
            defaultDistrict={locationSlugs.district}
            defaultLocality={locationSlugs.locality}
          />
        </div>
      </section>

      <section className="lg:col-span-2">
        {closureResult.error ? (
          <FormAlert tone="warning">
            Account-closure requests are not available in this environment yet. Your account and existing records are unaffected.
          </FormAlert>
        ) : (
          <AccountClosureRequestForm hasPendingRequest={Boolean(closureResult.data)} />
        )}
      </section>

      <aside className="space-y-4">
        <section className="rounded-xl border border-border bg-white p-5">
          <h2 className="text-base font-semibold">Account</h2>
          <dl className="mt-3 space-y-3 text-sm">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-3">
              <dt className="text-muted">Type</dt>
              <dd className="text-right font-medium">
                {accountTypeLabel(
                  profile?.account_type ?? metadataAccountType
                )}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4">
              <dt className="text-muted">Member since</dt>
              <dd className="text-right font-medium">
                {formatAccountDate(
                  profile?.created_at ?? user.created_at ?? null
                )}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-border bg-white p-5">
          <h2 className="text-base font-semibold">Legal &amp; policies</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            {policyState.acceptedAt
              ? `You accepted Terms & Conditions v${TERMS_VERSION} and Privacy Policy v${PRIVACY_VERSION} on ${formatAccountDate(policyState.acceptedAt)}.`
              : "You have not accepted the current policies yet."}
          </p>
          <ul className="mt-3 space-y-1 text-sm font-semibold">
            <li>
              <Link
                href="/terms"
                className="inline-flex min-h-11 items-center text-primary-text underline-offset-2 hover:text-primary-text-hover hover:underline"
              >
                Terms &amp; Conditions
              </Link>
            </li>
            <li>
              <Link
                href="/privacy"
                className="inline-flex min-h-11 items-center text-primary-text underline-offset-2 hover:text-primary-text-hover hover:underline"
              >
                Privacy Policy
              </Link>
            </li>
          </ul>
        </section>

        <section className="rounded-xl border border-primary/30 bg-primary-light p-5 text-sm leading-relaxed text-foreground">
          <h2 className="font-semibold text-primary-text">Account security</h2>
          <p className="mt-2">
            Your sign-in is handled securely. You can only sign in after you
            confirm your email address.
          </p>
        </section>
      </aside>
    </div>
  );
}
