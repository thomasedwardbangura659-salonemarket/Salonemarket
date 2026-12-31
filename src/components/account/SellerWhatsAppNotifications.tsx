"use client";

import { useActionState } from "react";
import { setSellerWhatsAppOrderNotificationsAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";
import { FormAlert } from "./FormAlert";

export default function SellerWhatsAppNotifications({
  enabled,
}: {
  enabled: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    setSellerWhatsAppOrderNotificationsAction,
    initialFormState
  );

  return (
    <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
      <h2 className="text-base font-semibold">WhatsApp order notifications</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">
        Choose whether CITYMarket may send automated new-order alerts to your
        seller WhatsApp number. This is separate from buyers contacting you.
        You can turn it off at any time.
      </p>
      {state.status !== "idle" ? (
        <div className="mt-3">
          <FormAlert tone={state.status === "success" ? "success" : "error"}>
            {state.message}
          </FormAlert>
        </div>
      ) : null}
      <form action={formAction} className="mt-4 space-y-3">
        <label className="flex items-start gap-3 text-sm leading-relaxed">
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={enabled}
            className="mt-1 h-4 w-4 rounded border-border"
          />
          <span>
            I agree to receive automated CITYMarket order notifications at my
            seller contact WhatsApp number. I understand that order management
            and all status changes must be completed inside CITYMarket.
          </span>
        </label>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save WhatsApp preference"}
        </button>
        <p className="text-xs text-muted">
          Current setting: {enabled ? "Enabled" : "Off"}
        </p>
      </form>
    </section>
  );
}
