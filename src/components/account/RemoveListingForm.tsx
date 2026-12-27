"use client";

import { useActionState } from "react";
import { removeOwnListingAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";

export default function RemoveListingForm({
  listingId,
  title,
}: {
  listingId: string;
  title: string;
}) {
  const [state, formAction, pending] = useActionState(
    removeOwnListingAction,
    initialFormState
  );

  return (
    <form
      action={formAction}
      className="inline-flex flex-col items-end gap-1"
      onSubmit={(event) => {
        if (
          !window.confirm(
            `Remove "${title}" from your products? Buyers will no longer see it. This cannot be undone from your seller account.`
          )
        ) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="listingId" value={listingId} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-11 items-center rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? "Removing…" : "Delete product"}
      </button>
      {state.status === "error" ? (
        <span className="max-w-52 text-right text-xs text-red-600">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
