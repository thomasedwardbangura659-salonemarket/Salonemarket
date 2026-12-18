"use client";

import { useActionState } from "react";
import { adminSetAccountSuspensionAction } from "@/app/admin/actions";
import type { FormState } from "@/lib/account-types";

const initialState: FormState = { status: "idle", message: "" };

export default function AdminSuspendForm({
  userId,
  suspended,
}: {
  userId: string;
  suspended: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    adminSetAccountSuspensionAction,
    initialState
  );

  if (suspended) {
    return (
      <div className="space-y-2">
        <form
          action={formAction}
          onSubmit={(event) => {
            if (!window.confirm("Restore this account's access?")) {
              event.preventDefault();
            }
          }}
        >
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="suspended" value="false" />
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? "Restoring…" : "Restore account"}
          </button>
        </form>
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

  return (
    <form
      action={formAction}
      className="space-y-1.5"
      onSubmit={(event) => {
        if (
          !window.confirm(
            "Suspend this account? They will not be able to post or change listings, manage inventory, place orders or update orders."
          )
        ) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="suspended" value="true" />
      <label className="sr-only" htmlFor={`suspend-reason-${userId}`}>
        Suspension reason
      </label>
      <input
        id={`suspend-reason-${userId}`}
        name="reason"
        type="text"
        required
        minLength={3}
        maxLength={500}
        placeholder="Suspension reason"
        className="block w-full min-w-40 rounded-lg border border-border bg-gray-50 px-2.5 py-1.5 text-xs outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "Suspending…" : "Suspend"}
      </button>
      {state.fieldErrors?.reason ? (
        <p className="text-xs text-red-700">{state.fieldErrors.reason}</p>
      ) : null}
      {state.status === "error" && !state.fieldErrors?.reason ? (
        <p role="alert" className="text-xs text-red-700">
          {state.message}
        </p>
      ) : null}
      {state.status === "success" ? (
        <p role="status" className="text-xs text-green-700">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
