"use client";

import { useActionState } from "react";
import { setListingStatusAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";

export default function ListingStatusForm({
  listingId,
  status,
  target: explicitTarget,
  label: explicitLabel,
}: {
  listingId: string;
  status?: "published" | "unpublished" | "pending_onboarding";
  target?: "published" | "unpublished";
  label?: string;
}) {
  const [state, formAction, pending] = useActionState(
    setListingStatusAction,
    initialFormState
  );
  const target =
    explicitTarget ?? (status === "published" ? "unpublished" : "published");
  const takesDown = target === "unpublished";
  const buttonLabel =
    explicitLabel ??
    (takesDown ? "Hide from buyers" : "Show to buyers");

  return (
    <form action={formAction} className="inline-flex flex-col items-end gap-1">
      <input type="hidden" name="listingId" value={listingId} />
      <input type="hidden" name="status" value={target} />
      <button
        type="submit"
        disabled={pending}
        className={
          takesDown
            ? "inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover disabled:cursor-not-allowed disabled:opacity-70"
            : "inline-flex min-h-11 items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
        }
      >
        {pending ? "Saving…" : buttonLabel}
      </button>
      {state.status === "error" ? (
        <span className="text-xs text-red-600">{state.message}</span>
      ) : null}
    </form>
  );
}
