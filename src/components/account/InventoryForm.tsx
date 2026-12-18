"use client";

import { useActionState } from "react";
import { sellerSetInventoryAction } from "@/app/account/seller/actions";
import type { FormState } from "@/lib/account-types";

const initialState: FormState = { status: "idle", message: "" };

export default function InventoryForm({
  listingId,
  quantity,
  disabled = false,
  disabledReason,
}: {
  listingId: string;
  quantity: number;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const [state, formAction, pending] = useActionState(
    sellerSetInventoryAction,
    initialState
  );

  return (
    <div className="space-y-1.5">
      <form action={formAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="listingId" value={listingId} />
        <label className="sr-only" htmlFor={`stock-${listingId}`}>
          Stock quantity
        </label>
        <input
          id={`stock-${listingId}`}
          type="number"
          name="quantity"
          min={0}
          max={100000}
          step={1}
          defaultValue={quantity}
          disabled={disabled || pending}
          required
          className="w-24 rounded-lg border border-border bg-gray-50 px-3 py-1.5 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={disabled || pending}
          className="rounded-lg bg-primary px-4 py-1.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Saving…" : "Update stock"}
        </button>
      </form>
      {disabled && disabledReason ? (
        <p className="text-xs text-muted">{disabledReason}</p>
      ) : null}
      {state.status === "error" ? (
        <p role="alert" className="text-xs text-red-700">
          {state.message}
        </p>
      ) : null}
      {state.status === "success" ? (
        <p role="status" className="text-xs text-green-700">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
