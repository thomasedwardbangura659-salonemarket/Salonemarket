"use client";

import { useActionState } from "react";
import { sellerUpdateOrderStatusAction } from "@/app/account/seller/actions";
import type { FormState } from "@/lib/account-types";

const initial: FormState = { status: "idle", message: "" };
export default function DeliveryReadyButton({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(sellerUpdateOrderStatusAction, initial);
  return <form action={action} className="mt-3 space-y-2">
    <input type="hidden" name="orderId" value={orderId} />
    <input type="hidden" name="status" value="ready_for_collection" />
    <button type="submit" disabled={pending} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60">
      {pending ? "Updating…" : "Mark ready for collection"}
    </button>
    {state.message ? <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "text-sm text-red-700" : "text-sm text-green-700"}>{state.message}</p> : null}
  </form>;
}
