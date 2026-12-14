"use client";

import { useActionState } from "react";
import { updateProfileAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";

export default function ProfileForm({
  email,
  defaultName,
  defaultPhone,
}: {
  email: string;
  defaultName: string;
  defaultPhone: string;
}) {
  const [state, formAction, pending] = useActionState(
    updateProfileAction,
    initialFormState
  );

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.status === "error" ? (
        <FormAlert tone="error">{state.message}</FormAlert>
      ) : null}
      {state.status === "success" ? (
        <FormAlert tone="success">{state.message}</FormAlert>
      ) : null}

      <div>
        <span className="text-sm font-medium text-foreground">
          Account email
        </span>
        <p className="mt-1.5 rounded-lg border border-border bg-gray-100 px-3 py-2.5 text-sm text-muted">
          {email}
        </p>
        <p className="mt-1 text-xs text-muted">
          Email changes are not available yet. Your email is confirmed by
          Supabase before you can sign in.
        </p>
      </div>

      <FormField
        label="Full name"
        name="fullName"
        autoComplete="name"
        required
        defaultValue={defaultName}
        error={state.fieldErrors?.fullName}
      />
      <FormField
        label="Phone number"
        name="phone"
        type="tel"
        autoComplete="tel"
        defaultValue={defaultPhone}
        hint="Used for account contact and seller enquiries."
        error={state.fieldErrors?.phone}
      />

      <button
        type="submit"
        disabled={pending}
        className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Saving…
          </>
        ) : (
          "Save changes"
        )}
      </button>
    </form>
  );
}
