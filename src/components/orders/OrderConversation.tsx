"use client";

import { useState, useTransition } from "react";

type Message = { id: string; sender_id: string; message: string; created_at: string };

export default function OrderConversation({ orderId, currentUserId, initialMessages }: {
  orderId: string; currentUserId: string; initialMessages: Message[];
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function send() {
    const message = draft.trim();
    if (!message || pending) return;
    setError("");
    startTransition(async () => {
      try {
        const response = await fetch("/api/account/order-messages", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, message }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Message could not be sent.");
        setMessages((current) => [...current, result.message]);
        setDraft("");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Message could not be sent.");
      }
    });
  }

  return (
    <section className="rounded-xl border border-border bg-white p-5">
      <h2 className="text-base font-semibold">Order conversation</h2>
      <p className="mt-1 text-sm text-muted">Messages are private to the buyer and seller for this order.</p>
      <ol className="mt-4 max-h-96 space-y-3 overflow-y-auto" aria-live="polite">
        {messages.length ? messages.map((item) => (
          <li key={item.id} className={item.sender_id === currentUserId ? "ml-6 rounded-xl bg-orange-50 p-3" : "mr-6 rounded-xl bg-gray-50 p-3"}>
            <p className="whitespace-pre-wrap break-words text-sm">{item.message}</p>
            <time className="mt-1 block text-right text-[11px] text-muted" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
          </li>
        )) : <li className="text-sm text-muted">No messages yet. You can send the first message here.</li>}
      </ol>
      <label className="mt-4 block text-sm font-semibold" htmlFor="order-message">Your message</label>
      <textarea id="order-message" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} rows={3} className="mt-2 w-full rounded-xl border border-border p-3 text-sm" placeholder="Write a message about this order…" />
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
      <button type="button" onClick={send} disabled={pending || !draft.trim()} className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-primary px-5 py-2 text-sm font-bold text-foreground disabled:opacity-50">{pending ? "Sending…" : "Send message"}</button>
    </section>
  );
}
