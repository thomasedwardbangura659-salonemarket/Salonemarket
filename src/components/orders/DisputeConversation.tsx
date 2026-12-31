"use client";

import { useActionState } from "react";
import { addDisputeMessageAction } from "@/app/account/orders/actions";
import { FormAlert } from "@/components/account/FormAlert";
import type { FormState } from "@/lib/account-types";

type MessageItem = {
  id: number;
  author_id: string;
  message: string;
  created_at: string;
};

const initialState: FormState = { status: "idle", message: "" };
const CLOSED = ["resolved_buyer", "resolved_seller", "refund_approved", "return_required", "replacement_approved", "rejected", "closed"];

export default function DisputeConversation({
  disputeId,
  orderId,
  buyerId,
  sellerId,
  status,
  items,
  canSend = true,
}: {
  disputeId: string;
  orderId: string;
  buyerId: string;
  sellerId: string;
  status: string;
  items: MessageItem[];
  canSend?: boolean;
}) {
  const [state, formAction, pending] = useActionState(addDisputeMessageAction, initialState);
  const open = canSend && !CLOSED.includes(status);

  function authorLabel(authorId: string) {
    if (authorId === buyerId) return "Buyer";
    if (authorId === sellerId) return "Seller";
    return "CITYMarket administrator";
  }

  return (
    <section className="rounded-xl border border-border bg-white p-4">
      <h3 className="text-sm font-semibold">Dispute conversation</h3>
      {items.length ? (
        <ol className="mt-3 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg bg-slate-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">{authorLabel(item.author_id)}</span>
                <time className="text-xs text-muted" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm">{item.message}</p>
            </li>
          ))}
        </ol>
      ) : <p className="mt-2 text-xs text-muted">No messages have been added to this case yet.</p>}
      {open ? (
        <form action={formAction} className="mt-4 space-y-2 border-t border-border pt-3">
          <input type="hidden" name="disputeId" value={disputeId} />
          <input type="hidden" name="orderId" value={orderId} />
          <label className="block text-sm font-medium">Add a case message
            <textarea name="message" required minLength={1} maxLength={4000} rows={3} className="mt-1 w-full rounded-lg border border-border p-3 text-sm" placeholder="Keep messages factual and related to this order." />
          </label>
          <button disabled={pending} className="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {pending ? "Sending…" : "Send message"}
          </button>
          {state.message ? <FormAlert tone={state.status === "error" ? "error" : "success"}>{state.message}</FormAlert> : null}
        </form>
      ) : <p className="mt-3 text-xs text-muted">This case is closed to new messages.</p>}
    </section>
  );
}
