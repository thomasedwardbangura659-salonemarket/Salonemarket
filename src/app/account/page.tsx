import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import {
  accountTypeLabel,
  formatAccountDate,
  sellerTypeLabel,
  type AccountType,
  type Profile,
  type SellerProfile,
} from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  formatDirectoryLocation,
  getLocationDirectory,
} from "@/lib/marketplace";
import {
  computeOnboardingProgress,
  onboardingMeta,
} from "@/lib/seller-onboarding";

export const metadata: Metadata = {
  title: "My Account — CITYMarket",
  description: "Manage your CITYMarket profile and seller account.",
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
    favouritesCountResult,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase
      .from("seller_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    getLocationDirectory(),
    supabase
      .from("favourites")
      .select("listing_id", { count: "exact", head: true })
      .eq("user_id", user.id),
  ]);

  const { data: founderFlag, error: founderError } = await supabase.rpc("is_founder");
  const isFounder = !founderError && founderFlag === true;

  const favouritesCount =
    !favouritesCountResult.error &&
    typeof favouritesCountResult.count === "number"
      ? favouritesCountResult.count
      : null;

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
  const sellerProgress = seller
    ? computeOnboardingProgress(seller, user.email ?? "")
    : null;
  const sellerBadge = sellerProgress
    ? onboardingMeta(sellerProgress.status)
    : null;

  return (
    <div className="space-y-4">
      {tablesMissing ? (
        <FormAlert tone="warning">
          Account details are not available right now. Please try again later.
        </FormAlert>
      ) : null}

      <div className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <h2 className="text-xl font-bold tracking-tight">Hello, {fullName}</h2>
        <p className="mt-1 text-sm text-muted">
          This is your CITYMarket account overview.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Your details</h2>
            <Link
              href="/account/profile"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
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
                    seller.city ?? ""
                  )}
                />
                {sellerProgress && sellerProgress.status === "incomplete" ? (
                  <DetailRow
                    label="Profile completion"
                    value={`${sellerProgress.percent}%`}
                  />
                ) : null}
              </dl>
              <Link
                href="/account/seller"
                className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Open seller profile →
              </Link>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                You have not set up a seller profile yet. Your seller home opens
                as soon as you register your details, and your seller profile is
                approved automatically once everything is complete.
              </p>
              <Link
                href="/account/seller"
                className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                Become a seller
              </Link>
            </>
          )}
        </section>
      </div>

      <div className="mb-4"><Link href="/account/wallet" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold hover:border-primary/40">Open CITYMarket Wallet (simulated)</Link></div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/account/favourites"
          className="rounded-xl border border-border bg-white p-5 transition-colors hover:border-primary/40"
        >
          <h2 className="text-sm font-semibold">Favourites</h2>
          <p className="mt-1 text-sm text-muted">
            {favouritesCount === null
              ? "Products you have saved for later."
              : favouritesCount === 0
                ? "No saved products yet. Tap the heart on a product to save it."
                : `${favouritesCount} saved product${favouritesCount === 1 ? "" : "s"}.`}
          </p>
        </Link>
        <Link
          href="/account/my-listings"
          className="rounded-xl border border-border bg-white p-5 transition-colors hover:border-primary/40"
        >
          <h2 className="text-sm font-semibold">My Products</h2>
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
        {isFounder ? (
          <Link
            href="/admin"
            className="rounded-xl border border-primary/30 bg-primary-light/40 p-5 transition-colors hover:border-primary"
          >
            <h2 className="text-sm font-semibold">Founder Admin</h2>
            <p className="mt-1 text-sm text-muted">
              Control CITYMarket systems, staff, ticket organisers and worker tasks.
            </p>
          </Link>
        ) : null}
        <Link
          href="/my-tasks"
          className="rounded-xl border border-border bg-white p-5 transition-colors hover:border-primary/40"
        >
          <h2 className="text-sm font-semibold">My Work Tasks</h2>
          <p className="mt-1 text-sm text-muted">
            View work assigned by the CITYMarket owner and report your progress.
          </p>
        </Link>
        <Link
          href="/products"
          className="rounded-xl border border-border bg-white p-5 transition-colors hover:border-primary/40"
        >
          <h2 className="text-sm font-semibold">Browse products</h2>
          <p className="mt-1 text-sm text-muted">
            Explore products and services across Sierra Leone.
          </p>
        </Link>
      </div>
    </div>
  );
}
