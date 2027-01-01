import type { Metadata } from "next";
import { FormAlert } from "@/components/account/FormAlert";
import { formatAccountDate } from "@/lib/account-types";
import { requireFounderAccess } from "@/lib/admin-permissions";
import { reviewAccountClosureRequestAction } from "./actions";

export const metadata: Metadata = {
  title: "Account-closure requests — Founder Admin",
  description: "Founder-only review of CITYMarket account-closure requests.",
  robots: { index: false, follow: false },
};

type ClosureRequest = {
  id: string;
  user_id: string;
  reason: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  requested_at: string;
  reviewed_at: string | null;
  review_note: string | null;
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

const SUCCESS: Record<string, string> = {
  approved: "Review decision recorded as approved. The account remains active; no data was deleted.",
  rejected: "Review decision recorded as rejected. The account remains active.",
};

const ERRORS: Record<string, string> = {
  invalid: "The review request was invalid. Refresh and try again.",
  unauthorised: "Only the marketplace founder can review these requests.",
  "not-found": "That request is no longer pending.",
  migration: "The account-closure review migration is not available in this database.",
  unknown: "The review decision could not be saved. Please try again.",
};

export default async function AccountClosuresPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireFounderAccess();
  const { data, error } = await supabase
    .from("account_closure_requests")
    .select("id, user_id, reason, status, requested_at, reviewed_at, review_note")
    .order("requested_at", { ascending: false })
    .limit(100);
  const requests = (data ?? []) as ClosureRequest[];
  const pending = requests.filter((request) => request.status === "pending");
  const reviewed = requests.filter((request) => request.status !== "pending");
  const success = SUCCESS[firstParam(params.reviewed)];
  const errorMessage = ERRORS[firstParam(params.error)];

  return (
    <div className="space-y-4">
      {success ? <FormAlert tone="success">{success}</FormAlert> : null}
      {errorMessage ? <FormAlert tone="error">{errorMessage}</FormAlert> : null}
      {error ? (
        <FormAlert tone="warning">
          Requests could not be loaded. Confirm that the Prompt 1 account-closure migrations have been applied to this environment.
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-primary/20 bg-primary-light/50 p-5">
        <h2 className="text-base font-semibold">Founder-only review</h2>
        <p className="mt-1 text-sm leading-relaxed">
          Approving or rejecting a request records a review decision only. It does not deactivate or delete the account. Before any future closure operation, check outstanding orders, disputes, payment obligations and statutory retention requirements separately.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Pending requests</h2>
          <span className="text-sm text-muted">{pending.length} pending</span>
        </div>
        {pending.length === 0 ? (
          <p className="mt-3 text-sm text-muted">There are no pending account-closure requests.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {pending.map((request) => (
              <li key={request.id} className="rounded-lg border border-border p-4">
                <p className="text-xs text-muted">
                  Requested {formatAccountDate(request.requested_at)}
                </p>
                <p className="mt-1 break-all text-xs text-muted">
                  Account ID: {request.user_id}
                </p>
                <p className="mt-3 whitespace-pre-wrap text-sm">
                  {request.reason || "No reason provided."}
                </p>
                <form action={reviewAccountClosureRequestAction} className="mt-4 space-y-3">
                  <input type="hidden" name="requestId" value={request.id} />
                  <label className="block">
                    <span className="text-sm font-medium">Founder review note (optional)</span>
                    <textarea
                      name="note"
                      maxLength={500}
                      rows={2}
                      className="mt-1.5 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      name="decision"
                      value="approved"
                      className="min-h-11 rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold"
                    >
                      Approve request
                    </button>
                    <button
                      type="submit"
                      name="decision"
                      value="rejected"
                      className="min-h-11 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700"
                    >
                      Reject request
                    </button>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <h2 className="text-base font-semibold">Previous decisions</h2>
        {reviewed.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No reviewed requests yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {reviewed.map((request) => (
              <li key={request.id} className="py-3">
                <p className="text-sm font-semibold capitalize">{request.status}</p>
                <p className="mt-1 break-all text-xs text-muted">
                  Account ID: {request.user_id}
                </p>
                <p className="mt-1 text-xs text-muted">
                  Requested {formatAccountDate(request.requested_at)}
                  {request.reviewed_at
                    ? ` · Reviewed ${formatAccountDate(request.reviewed_at)}`
                    : ""}
                </p>
                {request.review_note ? (
                  <p className="mt-2 text-sm">{request.review_note}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
