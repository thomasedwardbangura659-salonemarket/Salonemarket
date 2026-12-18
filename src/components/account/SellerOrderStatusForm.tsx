"use client";

import { useActionState } from "react";
import { sellerUpdateOrderStatusAction } from "@/app/account/seller/actions";
import type { FormState } from "@/lib/account-types";
import { orderStatusLabel } from "@/lib/orders";

const initialState: FormState = { status: "idle", message: "" };

export default function SellerOrderStatusForm({
  orderId,
  nextStatuses,
}: {
  orderId: string;
  nextStatuses: string[];
}) {
  const [state, formAction, pending] = useActionState(
    sellerUpdateOrderStatusAction,
    initialState
  );

  if (nextStatuses.length === 0) {
    return (
      <p className="rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm text-muted">
        This order is closed and cannot be changed further.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="orderId" value={orderId} />
      <div>
        <label
          htmlFor="seller-status"
          className="text-sm font-medium text-foreground"
        >
          Move order to
        </label>
        <select
          id="seller-status"
          name="status"
          defaultValue={nextStatuses[0]}
          className="mt-1 block w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark sm:max-w-xs"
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
          htmlFor="seller-note"
          className="text-sm font-medium text-foreground"
        >
          Note <span className="font-normal text-muted">(required to cancel)</span>
        </label>
        <textarea
          id="seller-note"
          name="note"
          rows={2}
          maxLength={500}
          placeholder="Optional update for the buyer, or the reason for cancelling"
          className="mt-1 block w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
        />
        {state.fieldErrors?.note ? (
          <p className="mt-1 text-xs text-red-700">{state.fieldErrors.note}</p>
        ) : null}
      </div>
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
    </form>
  );
}
