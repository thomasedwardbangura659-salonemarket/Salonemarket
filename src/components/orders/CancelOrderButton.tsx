"use client";

import { useActionState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import { cancelOrderAction } from "@/app/account/orders/actions";
import type { FormState } from "@/lib/account-types";

const initialState: FormState = { status: "idle", message: "" };

export default function CancelOrderButton({
  orderId,
}: {
  orderId: string;
}) {
  const [state, formAction, pending] = useActionState(
    cancelOrderAction,
    initialState
  );

  return (
    <div className="space-y-2">
      <form
        action={formAction}
        onSubmit={(event) => {
          if (!window.confirm("Cancel this order? Stock will be returned to the seller.")) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="orderId" value={orderId} />
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg border border-red-200 bg-white px-5 py-2.5 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Cancelling…" : "Cancel order"}
        </button>
      </form>
      {state.status === "error" ? (
        <FormAlert tone="error">{state.message}</FormAlert>
      ) : null}
    </div>
  );
}
