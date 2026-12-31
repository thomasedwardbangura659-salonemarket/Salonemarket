"use client";

import { useActionState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import { adminResolveOrderDisputeAction } from "@/app/admin/actions";
import type { FormState } from "@/lib/account-types";

const initialState: FormState = { status: "idle", message: "" };

export default function AdminDisputeDecisionForm({ disputeId, orderId, maxRefund }: { disputeId: string; orderId: string; maxRefund: number }) {
  const [state, formAction, pending] = useActionState(adminResolveOrderDisputeAction, initialState);
  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-border bg-white p-4">
      <h3 className="text-sm font-semibold">CITYMarket dispute decision</h3>
      <input type="hidden" name="disputeId" value={disputeId} />
      <input type="hidden" name="orderId" value={orderId} />
      <label className="block text-sm font-medium">Decision
        <select name="decision" required defaultValue="reject" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-white px-3">
          <option value="full_refund">Approve full refund</option>
          <option value="partial_refund">Approve partial refund</option>
          <option value="return">Require return</option>
          <option value="replacement">Approve replacement</option>
          <option value="reject">Reject complaint</option>
          <option value="no_action">Close without further action</option>
        </select>
      </label>
      <label className="block text-sm font-medium">Refund amount (SLE; 10% CITYMarket delivery service fee is excluded)
        <input name="amount" type="number" min="0" max={maxRefund} step="0.01" defaultValue="0" className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" />
      </label>
      <label className="block text-sm font-medium">Decision reason
        <textarea name="reason" required minLength={10} maxLength={2000} rows={4} className="mt-1 w-full rounded-lg border border-border p-3 text-sm" />
      </label>
      <button disabled={pending} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Recording…" : "Record final decision"}</button>
      {state.message ? <FormAlert tone={state.status === "error" ? "error" : "success"}>{state.message}</FormAlert> : null}
      <p className="text-xs text-muted">Approving a refund records the decision only. The order remains on hold until a supported simulated ledger refund is processed.</p>
    </form>
  );
}
