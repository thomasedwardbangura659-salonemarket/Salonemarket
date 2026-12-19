import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import type { Profile } from "@/lib/account-types";
import { isMissingRelationError } from "@/lib/db-errors";
import { requireFounder } from "@/lib/founder";
import { formatOrderDateTime } from "@/lib/orders";

export const metadata: Metadata = {
  title: "Audit Log — Founder Admin",
  description: "Founder actions recorded by CTMarket administration.",
};

type AuditRow = {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown> | null;
  created_at: string;
};

type ActorLookup = Pick<Profile, "id" | "full_name" | "email">;

const ACTION_LABELS: Record<string, string> = {
  "order.status": "Order status changed",
  "account.suspend": "Account suspended",
  "account.restore": "Account restored",
  "seller.onboarding_approved": "Seller profile approved automatically",
  "seller.approve": "Seller approved by founder",
  "seller.reject": "Seller profile marked as needing attention",
  "seller.suspend": "Seller suspended",
  "seller.reinstate": "Seller reinstated",
  "seller.revoke": "Seller privileges revoked",
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export default async function AdminAuditPage() {
  const { supabase } = await requireFounder();

  const { data, error } = await supabase
    .from("admin_audit_log")
    .select("id, actor_id, action, target_type, target_id, details, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  const unavailable =
    isMissingRelationError(error?.code) || error?.code === "42703";
  const rows = (data ?? []) as AuditRow[];

  const actorById = new Map<string, ActorLookup>();
  if (rows.length > 0) {
    const actorIds = [
      ...new Set(
        rows
          .map((row) => row.actor_id)
          .filter((value): value is string => Boolean(value))
      ),
    ];
    if (actorIds.length > 0) {
      const { data: actors } = await supabase
        .from("profiles")
        .select("id, full_name, email")
        .in("id", actorIds);
      for (const actor of (actors ?? []) as ActorLookup[]) {
        actorById.set(actor.id, actor);
      }
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Audit log</h2>
            <p className="mt-1 text-sm text-muted">
              Recorded changes to orders, seller profiles and account access.
              Entries are written by the database and cannot be edited here.
            </p>
          </div>
          <Link
            href="/admin/orders"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
          >
            View orders →
          </Link>
        </div>
      </section>

      {unavailable ? (
        <FormAlert tone="warning">
          The audit log is not available right now. Please try again later.
        </FormAlert>
      ) : error ? (
        <FormAlert tone="warning">
          The audit log could not be loaded right now. Refresh the page to try
          again.
        </FormAlert>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">No audit entries yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Automatic seller profile approvals, founder seller actions, order
            status changes and account suspensions will be recorded here.
          </p>
        </div>
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white">
          <ul className="divide-y divide-border">
            {rows.map((row) => {
              const actor = row.actor_id ? actorById.get(row.actor_id) : null;
              return (
                <li key={row.id} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {actionLabel(row.action)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {actor
                          ? `${actor.full_name} (${actor.email})`
                          : row.actor_id
                            ? "Unknown founder account"
                            : "System"}
                      </p>
                    </div>
                    <span className="text-xs text-muted">
                      {formatOrderDateTime(row.created_at)}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    Target:{" "}
                    <span className="font-medium text-foreground">
                      {row.target_type}
                    </span>{" "}
                    <span className="font-mono">{row.target_id}</span>
                  </p>
                  {row.target_type === "order" ? (
                    <Link
                      href={`/admin/orders/${row.target_id}`}
                      className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                    >
                      Open order →
                    </Link>
                  ) : row.target_type === "seller" ? (
                    <Link
                      href="/admin/sellers"
                      className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                    >
                      Open seller profile →
                    </Link>
                  ) : null}
                  {row.details && Object.keys(row.details).length > 0 ? (
                    <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-gray-50 p-2.5 text-[11px] leading-relaxed text-foreground">
                      {JSON.stringify(row.details, null, 2)}
                    </pre>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
