import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import SellerStatusBadge from "@/components/admin/SellerStatusBadge";
import StatCard from "@/components/admin/StatCard";
import {
  accountTypeLabel,
  formatAccountDate,
  sellerTypeLabel,
  type AccountType,
  type Profile,
  type SellerProfile,
  type VerificationStatus,
} from "@/lib/account-types";
import { requireFounder } from "@/lib/founder";
import {
  formatDirectoryLocation,
  getLocationDirectory,
} from "@/lib/marketplace";
import type { OnboardingStatus } from "@/lib/seller-onboarding";

export const metadata: Metadata = {
  title: "Overview — Founder Admin",
  description: "Marketplace overview for the CTMarket founder.",
};

type RecentProfile = Pick<
  Profile,
  "id" | "full_name" | "email" | "account_type" | "created_at"
>;

type RecentSeller = Pick<
  SellerProfile,
  | "id"
  | "store_name"
  | "seller_type"
  | "city"
  | "district_id"
  | "locality_id"
  | "verification_status"
  | "created_at"
> & { onboarding_status?: string | null };

const statusOrder: OnboardingStatus[] = [
  "incomplete",
  "approved",
  "suspended",
  "revoked",
];

const statusLabels: Record<OnboardingStatus, string> = {
  incomplete: "Profile incomplete",
  approved: "Approved sellers",
  suspended: "Suspended sellers",
  revoked: "Revoked sellers",
};

const legacyStatusFor: Record<OnboardingStatus, VerificationStatus> = {
  incomplete: "pending",
  approved: "verified",
  suspended: "suspended",
  revoked: "rejected",
};

export default async function AdminOverviewPage() {
  const { supabase } = await requireFounder();
  const directory = await getLocationDirectory();

  const [
    customers,
    sellers,
    recentProfiles,
    recentSellers,
    ordersCount,
    suspendedAccounts,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("account_type", "customer"),
    supabase
      .from("seller_profiles")
      .select("id", { count: "exact", head: true }),
    supabase
      .from("profiles")
      .select("id, full_name, email, account_type, created_at")
      .order("created_at", { ascending: false })
      .limit(6),
    supabase
      .from("seller_profiles")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(6),
    supabase
      .from("orders")
      .select("id", { count: "exact", head: true }),
    supabase
      .from("account_suspensions")
      .select("user_id", { count: "exact", head: true }),
  ]);

  const onboardingCountResults = await Promise.all(
    statusOrder.map((status) =>
      supabase
        .from("seller_profiles")
        .select("id", { count: "exact", head: true })
        .eq("onboarding_status", status)
    )
  );

  let statusCounts: Record<OnboardingStatus, number>;
  let statusCountsError = false;
  if (onboardingCountResults.some((result) => result.error)) {
    const [pending, verified, rejected, suspendedLegacy] = await Promise.all([
      supabase
        .from("seller_profiles")
        .select("id", { count: "exact", head: true })
        .eq("verification_status", "pending"),
      supabase
        .from("seller_profiles")
        .select("id", { count: "exact", head: true })
        .eq("verification_status", "verified"),
      supabase
        .from("seller_profiles")
        .select("id", { count: "exact", head: true })
        .eq("verification_status", "rejected"),
      supabase
        .from("seller_profiles")
        .select("id", { count: "exact", head: true })
        .eq("verification_status", "suspended"),
    ]);
    statusCountsError = [pending, verified, rejected, suspendedLegacy].some(
      (result) => result.error
    );
    statusCounts = {
      incomplete: (pending.count ?? 0) + (rejected.count ?? 0),
      approved: verified.count ?? 0,
      suspended: suspendedLegacy.count ?? 0,
      revoked: 0,
    };
  } else {
    statusCounts = {
      incomplete: onboardingCountResults[0].count ?? 0,
      approved: onboardingCountResults[1].count ?? 0,
      suspended: onboardingCountResults[2].count ?? 0,
      revoked: onboardingCountResults[3].count ?? 0,
    };
  }

  const profiles = (recentProfiles.data ?? []) as RecentProfile[];
  const sellersList = (recentSellers.data ?? []) as RecentSeller[];

  const loadFailed = [
    customers,
    sellers,
    recentProfiles,
    recentSellers,
  ].some((result) => result.error) || statusCountsError;

  const orderLayerUnavailable = Boolean(
    ordersCount.error || suspendedAccounts.error
  );

  return (
    <div className="space-y-4">
      {loadFailed ? (
        <FormAlert tone="warning">
          Some dashboard data could not be loaded. Refresh the page, or check
          that the founder migration has been applied.
        </FormAlert>
      ) : null}
      {orderLayerUnavailable ? (
        <FormAlert tone="warning">
          Order oversight and account suspension require the latest marketplace
          database migration. Apply{" "}
          <code className="font-mono text-xs">
            supabase/migrations/20261216120000_orders_inventory_admin.sql
          </code>{" "}
          to enable them.
        </FormAlert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Customer accounts"
          value={customers.count ?? 0}
          hint="Accounts that have not set up a seller profile"
        />
        <StatCard
          label="Seller accounts"
          value={sellers.count ?? 0}
          hint="Individual and business sellers"
        />
        <StatCard
          label="Profile incomplete"
          value={statusCounts.incomplete}
          hint="Sellers completing their profile; products stay hidden"
        />
        <StatCard
          label="Approved sellers"
          value={statusCounts.approved}
          hint="Profile complete; eligible products visible"
        />
        <StatCard
          label="Orders"
          value={ordersCount.error ? "—" : (ordersCount.count ?? 0)}
          hint="Orders placed by buyers"
        />
        <StatCard
          label="Suspended accounts"
          value={
            suspendedAccounts.error ? "—" : (suspendedAccounts.count ?? 0)
          }
          hint="Accounts currently blocked by a founder"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-white p-5">
          <h2 className="text-base font-semibold">Seller profiles</h2>
          <p className="mt-1 text-sm text-muted">
            Seller profiles are approved automatically once every requirement is
            complete. Founders can investigate, suspend, reinstate or revoke
            seller privileges.
          </p>
          <ul className="mt-4 divide-y divide-border text-sm">
            {statusOrder.map((status) => (
              <li key={status}>
                <Link
                  href={`/admin/sellers?status=${status}`}
                  className="flex items-center justify-between gap-3 py-2.5 transition-colors hover:text-primary-text-hover"
                >
                  <span className="font-medium">{statusLabels[status]}</span>
                  <span className="flex items-center gap-3">
                    <span className="tabular-nums text-muted">
                      {statusCounts[status]}
                    </span>
                    <SellerStatusBadge
                      status={legacyStatusFor[status]}
                      onboardingStatus={status}
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href="/admin/sellers"
            className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
          >
            Open seller profiles →
          </Link>
        </section>

        <section className="rounded-xl border border-border bg-white p-5">
          <h2 className="text-base font-semibold">Marketplace activity</h2>
          <p className="mt-1 text-sm text-muted">
            Approved sellers can publish listings to the public marketplace.
            Categories and locations are managed from this console.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-dashed border-border bg-gray-50 p-4">
              <p className="text-sm font-semibold">Listings</p>
              <p className="mt-1 text-xs text-muted">
                Review seller listings and publish, unpublish or remove them.
              </p>
              <Link
                href="/admin/listings"
                className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Moderate listings →
              </Link>
            </div>
            <div className="rounded-lg border border-dashed border-border bg-gray-50 p-4">
              <p className="text-sm font-semibold">Categories</p>
              <p className="mt-1 text-xs text-muted">
                Create, edit and deactivate categories, and review seller
                suggestions.
              </p>
              <Link
                href="/admin/categories"
                className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Manage categories →
              </Link>
            </div>
            <div className="rounded-lg border border-dashed border-border bg-gray-50 p-4">
              <p className="text-sm font-semibold">Locations</p>
              <p className="mt-1 text-xs text-muted">
                Maintain the 16 districts and their towns and communities.
              </p>
              <Link
                href="/admin/locations"
                className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Manage locations →
              </Link>
            </div>
            <div className="rounded-lg border border-dashed border-border bg-gray-50 p-4">
              <p className="text-sm font-semibold">Orders</p>
              <p className="mt-1 text-xs text-muted">
                Track buyer orders and step in when a seller needs support.
              </p>
              <Link
                href="/admin/orders"
                className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Oversee orders →
              </Link>
            </div>
            <div className="rounded-lg border border-dashed border-border bg-gray-50 p-4">
              <p className="text-sm font-semibold">Audit log</p>
              <p className="mt-1 text-xs text-muted">
                Review recorded founder actions on orders, sellers and accounts.
              </p>
              <Link
                href="/admin/audit"
                className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                View audit log →
              </Link>
            </div>
            <div className="rounded-lg border border-dashed border-border bg-gray-50 p-4">
              <p className="text-sm font-semibold">Staff &amp; roles</p>
              <p className="mt-1 text-xs text-muted">
                Manage admin, staff and support access.
              </p>
              <Link
                href="/admin/staff"
                className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Open staff roles →
              </Link>
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Newest accounts</h2>
            <Link
              href="/admin/accounts"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
            >
              View all
            </Link>
          </div>
          {profiles.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No accounts yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-sm">
              {profiles.map((profile) => (
                <li
                  key={profile.id}
                  className="flex items-start justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{profile.full_name}</p>
                    <p className="truncate text-xs text-muted">
                      {profile.email}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs font-medium">
                      {accountTypeLabel(profile.account_type as AccountType)}
                    </p>
                    <p className="text-xs text-muted">
                      {formatAccountDate(profile.created_at)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Newest sellers</h2>
            <Link
              href="/admin/sellers"
              className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
            >
              Review
            </Link>
          </div>
          {sellersList.length === 0 ? (
            <p className="mt-3 text-sm text-muted">
              No sellers yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-sm">
              {sellersList.map((seller) => (
                <li
                  key={seller.id}
                  className="flex items-start justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{seller.store_name}</p>
                    <p className="truncate text-xs text-muted">
                      {sellerTypeLabel(seller.seller_type)} ·{" "}
                      {formatDirectoryLocation(
                        directory,
                        seller.district_id,
                        seller.locality_id,
                        seller.city
                      )}{" "}
                      · {formatAccountDate(seller.created_at)}
                    </p>
                  </div>
                  <SellerStatusBadge
                    status={seller.verification_status}
                    onboardingStatus={seller.onboarding_status}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
