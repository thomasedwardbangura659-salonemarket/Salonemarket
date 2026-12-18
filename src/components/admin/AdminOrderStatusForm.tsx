"use client";

import { useActionState } from "react";
import { adminUpdateOrderStatusAction } from "@/app/admin/actions";
import type { FormState } from "@/lib/account-types";
import { orderStatusLabel } from "@/lib/orders";

const initialState: FormState = { status: "idle", message: "" };

export default function AdminOrderStatusForm({
  orderId,
  nextStatuses,
}: {
  orderId: string;
  nextStatuses: string[];
}) {
  const [state, formAction, pending] = useActionState(
    adminUpdateOrderStatusAction,
    initialState
  );

  if (nextStatuses.length === 0) {
    return (
      <p className="rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm text-muted">
        This order is closed and cannot be moved to another status.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="orderId" value={orderId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="admin-status"
            className="text-sm font-medium text-foreground"
          >
            Move order to
          </label>
          <select
            id="admin-status"
            name="status"
            defaultValue={nextStatuses[0]}
            className="mt-1 block w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          >
            {nextStatuses.map((status) => (
              <option key={status} value={status}>
                {orderStatusLabel(status)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor="admin-note"
            className="text-sm font-medium text-foreground"
          >
            Note <span className="font-normal text-muted">(required to cancel)</span>
          </label>
          <input
            id="admin-note"
            name="note"
            type="text"
            maxLength={500}
            className="mt-1 block w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          />
        </div>
      </div>
      {state.fieldErrors?.note ? (
        <p className="text-xs text-red-700">{state.fieldErrors.note}</p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "Updating…" : "Update status"}
      </button>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-red-700">
          {state.message}
        </p>
      ) : null}
      {state.status === "success" ? (
        <p role="status" className="text-sm text-green-700">
          {state.message}
        </p>
      ) : null}
      <p className="text-xs text-muted">
        Every founder status change is recorded in the audit log.
      </p>
    </form>
  );
}
