import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import {
  accountTypeLabel,
  formatAccountDate,
  sellerTypeLabel,
  verificationMeta,
  type AccountType,
  type Profile,
  type SellerProfile,
} from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  formatDirectoryLocation,
  getLocationDirectory,
} from "@/lib/marketplace";

export const metadata: Metadata = {
  title: "My Account — CTMarket",
  description: "Manage your CTMarket profile and seller account.",
};

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border pb-3 last:border-0 last:pb-0">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}

export default async function AccountOverviewPage() {
  const { supabase, user } = await requireUser();

  const [
    { data: profileData, error: profileError },
    { data: sellerData, error: sellerError },
    directory,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase
      .from("seller_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    getLocationDirectory(),
  ]);

  const tablesMissing =
    profileError?.code === "42P01" || sellerError?.code === "42P01";

  const profile = (profileData ?? null) as Profile | null;
  const seller = (sellerData ?? null) as SellerProfile | null;
  const metadata = user.user_metadata ?? {};

  const metadataName =
    typeof metadata.full_name === "string" ? metadata.full_name : "";
  const metadataPhone =
    typeof metadata.phone === "string" ? metadata.phone : "";
  const metadataAccountType: AccountType =
    metadata.account_type === "seller" ? "seller" : "customer";

  const fullName = profile?.full_name || metadataName || "Your account";
  const phone = profile?.phone || metadataPhone;
  const accountType = profile?.account_type ?? metadataAccountType;
  const sellerBadge = seller ? verificationMeta(seller.verification_status) : null;

  return (
    <div className="space-y-4">
      {tablesMissing ? (
        <FormAlert tone="warning">
          The account database tables are not set up yet. Apply the SQL
          migrations in{" "}
          <code className="font-mono text-xs">supabase/migrations</code> to
          enable profiles and seller onboarding.
        </FormAlert>
      ) : null}

      <div className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <h2 className="text-xl font-bold tracking-tight">Hello, {fullName}</h2>
        <p className="mt-1 text-sm text-muted">
          This is your CTMarket account overview.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Your details</h2>
            <Link
              href="/account/profile"
              className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
            >
              Edit
            </Link>
          </div>
          <dl className="mt-4 space-y-3 text-sm">
            <DetailRow label="Full name" value={fullName} />
            <DetailRow label="Email" value={user.email ?? "—"} />
            <DetailRow label="Phone" value={phone || "Not added"} />
            <DetailRow label="Account type" value={accountTypeLabel(accountType)} />
            {profile?.district_id || profile?.locality_id ? (
              <DetailRow
                label="Location"
                value={formatDirectoryLocation(
                  directory,
                  profile.district_id,
                  profile.locality_id,
                  "Not added"
                )}
              />
            ) : null}
            <DetailRow
              label="Member since"
              value={formatAccountDate(
                profile?.created_at ?? user.created_at ?? null
              )}
            />
          </dl>
        </section>

        <section className="rounded-xl border border-border bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Seller profile</h2>
            {sellerBadge ? (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${sellerBadge.className}`}
              >
                {sellerBadge.label}
              </span>
            ) : null}
          </div>

          {seller ? (
            <>
              <dl className="mt-4 space-y-3 text-sm">
                <DetailRow label="Store name" value={seller.store_name} />
                <DetailRow
                  label="Seller type"
                  value={sellerTypeLabel(seller.seller_type)}
                />
                <DetailRow
                  label="Location"
                  value={formatDirectoryLocation(
                    directory,
                    seller.district_id,
                    seller.locality_id,
                    seller.city
                  )}
                />
              </dl>
              <Link
                href="/account/seller"
                className="mt-4 inline-block text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Open seller dashboard →
              </Link>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                You have not set up a seller profile yet. Seller profiles are
                reviewed before verification is granted.
              </p>
              <Link
                href="/account/seller"
                className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
              >
                Become a seller
              </Link>
            </>
          )}
        </section>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Link
          href="/account/my-listings"
          className="rounded-xl border border-border bg-white p-5 transition-colors hover:border-primary/40"
        >
          <h2 className="text-sm font-semibold">My Listings</h2>
          <p className="mt-1 text-sm text-muted">
            Review the items you have posted.
          </p>
        </Link>
        <Link
          href="/account/orders"
          className="rounded-xl border border-border bg-white p-5 transition-colors hover:border-primary/40"
        >
          <h2 className="text-sm font-semibold">My Orders</h2>
          <p className="mt-1 text-sm text-muted">
            Track orders and review your purchase history.
          </p>
        </Link>
        <Link
          href="/products"
          className="rounded-xl border border-border bg-white p-5 transition-colors hover:border-primary/40"
        >
          <h2 className="text-sm font-semibold">Browse listings</h2>
          <p className="mt-1 text-sm text-muted">
            Explore products and services across Sierra Leone.
          </p>
        </Link>
      </div>
    </div>
  );
}
