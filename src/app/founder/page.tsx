import type { Metadata } from "next";
import Link from "next/link";
import { isMissingFunctionError } from "@/lib/db-errors";
import { requireFounderPortal } from "@/lib/founder";
import { formatOrderDateTime } from "@/lib/orders";
import { createSupabasePublicClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Founder office — CITYMarket",
  description: "Private founder control centre for CITYMarket.",
  robots: { index: false, follow: false },
};

type AuditRow = {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  created_at: string;
};

type ActorLookup = {
  id: string;
  full_name: string;
  email: string;
};

type TransportOverview = {
  drivers?: { total?: number; pending?: number; verified?: number };
  online_drivers?: number;
  trips?: { active?: number };
};

type QueryCount = { count: number | null; error: unknown };

const ACTION_LABELS: Record<string, string> = {
  "order.status": "Order status changed",
  "account.suspend": "Account suspended",
  "account.restore": "Account restored",
  "seller.onboarding_approved": "Seller approved automatically",
  "seller.approve": "Seller approved by staff",
  "seller.reject": "Seller marked for attention",
  "seller.suspend": "Seller suspended",
  "seller.reinstate": "Seller reinstated",
  "seller.revoke": "Seller privileges revoked",
  "listing.published": "Listing published",
  "listing.unpublished": "Listing unpublished",
  "listing.removed": "Listing removed",
  "advertisement.published": "Advertisement published",
  "advertisement.paused": "Advertisement paused",
  "advertisement.removed": "Advertisement removed",
  "category.create": "Category created",
  "category.update": "Category updated",
  "location.create": "Locality created",
  "location.update": "Locality updated",
  "staff.grant": "Staff role granted",
  "staff.revoke": "Staff role revoked",
  "staff.permission_grant": "Staff permission granted",
  "staff.permission_revoke": "Staff permission revoked",
  "staff.suspend": "Staff account suspended",
  "staff.reinstate": "Staff account reinstated",
};

const MODULES: {
  href: string;
  title: string;
  description: string;
}[] = [
  {
    href: "/admin/accounts",
    title: "Accounts & users",
    description:
      "Review buyer and seller accounts, inspect profiles and suspend or restore access.",
  },
  {
    href: "/admin/sellers",
    title: "Seller management",
    description:
      "Inspect seller identity and onboarding details, and manage seller standing.",
  },
  {
    href: "/admin/staff",
    title: "Staff & permissions",
    description:
      "Founder-only: appoint or remove staff, grant individual permissions and suspend staff accounts.",
  },
  {
    href: "/admin/listings",
    title: "Listings & moderation",
    description:
      "Publish, unpublish or remove seller listings with an audited moderation note.",
  },
  {
    href: "/admin/advertisements",
    title: "Advertisements",
    description:
      "Publish, pause or remove flyers and announcements; founder-paused protections stay enforced.",
  },
  {
    href: "/admin/orders",
    title: "Orders & activity",
    description:
      "Track buyer orders and step in when a seller needs support. Completed orders are never altered here.",
  },
  {
    href: "/admin/categories",
    title: "Categories",
    description:
      "Maintain categories and subcategories; deactivate instead of deleting.",
  },
  {
    href: "/admin/locations",
    title: "Locations",
    description:
      "Maintain the 16 districts and their towns and communities; deactivate instead of deleting.",
  },
  {
    href: "/founder/financial-control",
    title: "Financial & delivery control",
    description:
      "Founder-only simulated financial monitoring, delivery agent oversight, refund and settlement visibility, with audited agent access controls.",
  },
  {
    href: "/transport/admin",
    title: "Transport administration",
    description:
      "Verify drivers, monitor live trips and review transport reports.",
  },
  {
    href: "/admin/audit",
    title: "Audit & security",
    description:
      "Read the append-only administrative audit log, including denied access attempts.",
  },
  {
    href: "/admin/audit?action=denied",
    title: "Denied attempts",
    description:
      "Review blocked or rejected administrative operations recorded by the server.",
  },
];

function countValue(result: QueryCount): number | null {
  if (result.error) return null;
  return result.count ?? 0;
}

function actionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  if (action.startsWith("denied.")) {
    return `Denied access attempt — ${action.slice("denied.".length)}`;
  }
  return action.replace(/[._]/g, " ");
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | string | null;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-white">
        {value === null ? "—" : value}
      </p>
      {hint ? <p className="mt-1 text-xs text-slate-400">{hint}</p> : null}
    </div>
  );
}

export default async function FounderOverviewPage() {
  const access = await requireFounderPortal();
  const { supabase } = access;
  const nowIso = new Date().toISOString();

  const [
    accountsTotal,
    buyers,
    sellersTotal,
    sellersApproved,
    sellersIncomplete,
    sellersRestricted,
    ordersTotal,
    listingsPublished,
    listingsUnpublished,
    listingsRemoved,
    adsPublished,
    adsModerationPaused,
    auditResult,
    deniedResult,
    staffResult,
    transportResult,
  ] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }),
    supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("account_type", "customer"),
    supabase.from("seller_profiles").select("id", { count: "exact", head: true }),
    supabase
      .from("seller_profiles")
      .select("id", { count: "exact", head: true })
      .eq("onboarding_status", "approved"),
    supabase
      .from("seller_profiles")
      .select("id", { count: "exact", head: true })
      .eq("onboarding_status", "incomplete"),
    supabase
      .from("seller_profiles")
      .select("id", { count: "exact", head: true })
      .in("onboarding_status", ["suspended", "revoked"]),
    supabase.from("orders").select("id", { count: "exact", head: true }),
    supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("status", "published"),
    supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("status", "unpublished"),
    supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("status", "removed"),
    supabase
      .from("advertisements")
      .select("id", { count: "exact", head: true })
      .eq("status", "published")
      .gt("expires_at", nowIso),
    supabase
      .from("advertisements")
      .select("id", { count: "exact", head: true })
      .eq("paused_by_moderation", true),
    supabase
      .from("admin_audit_log")
      .select("id, actor_id, action, target_type, target_id, created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(8),
    supabase
      .from("admin_audit_log")
      .select("id, actor_id, action, target_type, target_id, created_at")
      .like("action", "denied.%")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(6),
    supabase.rpc("admin_list_staff_detailed"),
    supabase.rpc("transport_admin_overview"),
  ]);

  let staffCount: number | null = null;
  if (!staffResult.error) {
    staffCount = Array.isArray(staffResult.data) ? staffResult.data.length : 0;
  } else if (isMissingFunctionError(staffResult.error.code)) {
    const legacy = await supabase.rpc("admin_list_staff");
    if (!legacy.error) {
      staffCount = Array.isArray(legacy.data) ? legacy.data.length : 0;
    }
  }

  let transport: TransportOverview | null = null;
  if (
    !transportResult.error &&
    transportResult.data &&
    typeof transportResult.data === "object"
  ) {
    transport = transportResult.data as TransportOverview;
  }

  const publicClient = await createSupabasePublicClient();
  let eligibleListings: number | null = null;
  let eligibleAds: number | null = null;
  if (publicClient) {
    const [listingsResult, adsResult] = await Promise.all([
      publicClient.from("listings").select("id", { count: "exact", head: true }),
      publicClient
        .from("advertisements")
        .select("id", { count: "exact", head: true }),
    ]);
    eligibleListings = countValue(listingsResult);
    eligibleAds = countValue(adsResult);
  }

  const auditRows = (auditResult.data ?? []) as AuditRow[];
  const deniedRows = (deniedResult.data ?? []) as AuditRow[];
  const auditUnavailable = Boolean(auditResult.error);
  const deniedUnavailable = Boolean(deniedResult.error);

  const actorIds = [
    ...new Set(
      [...auditRows, ...deniedRows]
        .map((row) => row.actor_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  const actorById = new Map<string, ActorLookup>();
  if (actorIds.length > 0) {
    const { data: actors } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", actorIds);
    for (const actor of (actors ?? []) as ActorLookup[]) {
      actorById.set(actor.id, actor);
    }
  }

  const anyDataError = [
    accountsTotal,
    buyers,
    sellersTotal,
    sellersApproved,
    sellersIncomplete,
    sellersRestricted,
    ordersTotal,
    listingsPublished,
    listingsUnpublished,
    listingsRemoved,
    adsPublished,
    adsModerationPaused,
  ].some((result) => result.error);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-orange-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-orange-950/40 p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-400">
          Founder control centre
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Marketplace overview
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">
          Real-time figures from the marketplace database for the verified
          founder account. Administrative modules below reuse the existing
          permission-checked pages, so every action is still authorised on the
          server and recorded in the audit log.
        </p>
        <p className="mt-2 text-xs text-slate-400">
          Signed in as {access.user.email} · Founder role verified by the
          database
        </p>
      </section>

      {anyDataError ? (
        <div
          role="status"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          Some marketplace figures could not be loaded. Refresh to try again.
        </div>
      ) : null}

      <section aria-labelledby="founder-pulse-heading" className="space-y-3">
        <h2 id="founder-pulse-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-300">
          Marketplace pulse
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            label="Registered accounts"
            value={countValue(accountsTotal)}
            hint={`${countValue(buyers) ?? "—"} buyer accounts`}
          />
          <Metric
            label="Seller accounts"
            value={countValue(sellersTotal)}
            hint={`${countValue(sellersApproved) ?? "—"} approved · ${
              countValue(sellersRestricted) ?? "—"
            } suspended or revoked`}
          />
          <Metric
            label="Pending seller profiles"
            value={countValue(sellersIncomplete)}
            hint="Incomplete onboarding; their listings stay hidden"
          />
          <Metric
            label="Eligible public listings"
            value={eligibleListings}
            hint={`${countValue(listingsPublished) ?? "—"} published · ${
              countValue(listingsUnpublished) ?? "—"
            } unpublished · ${countValue(listingsRemoved) ?? "—"} removed`}
          />
          <Metric
            label="Live public advertisements"
            value={eligibleAds}
            hint={`${countValue(adsPublished) ?? "—"} published · ${
              countValue(adsModerationPaused) ?? "—"
            } paused by moderation`}
          />
          <Metric
            label="Orders"
            value={countValue(ordersTotal)}
            hint="Orders placed by buyers"
          />
          <Metric
            label="Staff accounts"
            value={staffCount}
            hint="Founder, admin, staff and support accounts"
          />
          <Metric
            label="Transport activity"
            value={transport?.trips?.active ?? null}
            hint={`${transport?.drivers?.total ?? "—"} drivers · ${
              transport?.drivers?.pending ?? "—"
            } pending · ${transport?.online_drivers ?? "—"} online`}
          />
        </div>
      </section>

      <section aria-labelledby="founder-modules-heading" className="space-y-3">
        <h2 id="founder-modules-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-300">
          Control modules
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((module) => (
            <Link
              key={module.href}
              href={module.href}
              className="group rounded-xl border border-slate-800 bg-slate-900 p-4 transition-colors hover:border-orange-500/50 hover:bg-slate-900/70"
            >
              <p className="flex items-center justify-between gap-2 text-sm font-semibold text-white group-hover:text-orange-300">
                <span>{module.title}</span>
                <span aria-hidden="true" className="text-orange-400">
                  →
                </span>
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {module.description}
              </p>
            </Link>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900 p-4">
        <h2 className="text-sm font-semibold text-white">
          Support announcements
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
          The donation support announcement is code-managed and unchanged: each
          account sees at most one announcement per due window (09:00 and 18:00
          Africa/Freetown), tracked per account. There are no administrative
          controls for it, and the payment model is untouched.
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section
          aria-labelledby="founder-recent-actions-heading"
          className="rounded-xl border border-slate-800 bg-slate-900 p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2
              id="founder-recent-actions-heading"
              className="text-sm font-semibold text-white"
            >
              Recent administrative actions
            </h2>
            <Link
              href="/admin/audit"
              className="text-xs font-semibold text-orange-400 hover:text-orange-300"
            >
              Full audit log →
            </Link>
          </div>
          {auditUnavailable ? (
            <p className="mt-3 text-xs text-slate-400">
              Audit records are unavailable right now.
            </p>
          ) : auditRows.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">
              No administrative actions recorded yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-800">
              {auditRows.map((row) => {
                const actor = row.actor_id
                  ? actorById.get(row.actor_id)
                  : undefined;
                return (
                  <li key={row.id} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="text-xs font-medium text-slate-100">
                      {actionLabel(row.action)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {actor
                        ? `${actor.full_name || actor.email} · ${actor.email}`
                        : "System"}{" "}
                      · {row.target_type}
                      {row.target_id ? ` ${row.target_id.slice(0, 8)}` : ""} ·{" "}
                      {formatOrderDateTime(row.created_at)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="founder-security-events-heading"
          className="rounded-xl border border-slate-800 bg-slate-900 p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2
              id="founder-security-events-heading"
              className="text-sm font-semibold text-white"
            >
              Security events
            </h2>
            <Link
              href="/admin/audit?action=denied"
              className="text-xs font-semibold text-orange-400 hover:text-orange-300"
            >
              Denied attempts →
            </Link>
          </div>
          {deniedUnavailable ? (
            <p className="mt-3 text-xs text-slate-400">
              Security events are unavailable right now.
            </p>
          ) : deniedRows.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">
              No denied administrative attempts have been recorded.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-800">
              {deniedRows.map((row) => {
                const actor = row.actor_id
                  ? actorById.get(row.actor_id)
                  : undefined;
                return (
                  <li key={row.id} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="text-xs font-medium text-amber-200">
                      {actionLabel(row.action)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {actor ? actor.email : "Unknown account"} ·{" "}
                      {formatOrderDateTime(row.created_at)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
