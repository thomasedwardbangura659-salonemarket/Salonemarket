"use client";

import { useActionState } from "react";
import { setListingStatusAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";

export default function ListingStatusForm({
  listingId,
  status,
}: {
  listingId: string;
  status: "published" | "unpublished";
}) {
  const [state, formAction, pending] = useActionState(
    setListingStatusAction,
    initialFormState
  );
  const target = status === "published" ? "unpublished" : "published";

  return (
    <form action={formAction} className="inline-flex flex-col items-end gap-1">
      <input type="hidden" name="listingId" value={listingId} />
      <input type="hidden" name="status" value={target} />
      <button
        type="submit"
        disabled={pending}
        className={
          status === "published"
            ? "rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover disabled:cursor-not-allowed disabled:opacity-70"
            : "rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
        }
      >
        {pending
          ? "Saving…"
          : status === "published"
            ? "Unpublish"
            : "Publish"}
      </button>
      {state.status === "error" ? (
        <span className="text-xs text-red-600">{state.message}</span>
      ) : null}
    </form>
  );
}
