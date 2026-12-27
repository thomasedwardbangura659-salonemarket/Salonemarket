"use client";

import { useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type RegistrationResult = {
  ticket_number: string;
  project_name: string;
  project_type: "event" | "transport";
  registered: boolean;
};

export default function TicketRegistrationForm({ token }: { token: string }) {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RegistrationResult | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || result) return;
    setError(null);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Registration is temporarily unavailable. Please try again later.");
      return;
    }
    setPending(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("register_ticket", {
        p_qr_token: token,
        p_full_name: fullName.trim(),
        p_phone: phone.trim(),
      });
      if (rpcError) {
        setError(
          rpcError.message.includes("already been registered")
            ? "This ticket has already been registered. Its registration cannot be changed."
            : rpcError.message.includes("expired")
              ? "This ticket has expired."
              : rpcError.message.includes("cancelled")
                ? "This ticket has been cancelled."
                : "We could not register this ticket. Check the details and try again."
        );
        return;
      }
      setResult(data as RegistrationResult);
    } catch {
      setError("We could not reach CTMarket. Check your internet connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (result) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center" aria-live="polite">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-3xl text-emerald-700" aria-hidden="true">✓</div>
        <h2 className="mt-4 text-xl font-bold text-emerald-950">Registration successful</h2>
        <p className="mt-2 text-sm text-emerald-900">Your details have been registered and locked for this ticket.</p>
        <dl className="mt-5 space-y-2 rounded-xl bg-white p-4 text-left text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted">Event / service</dt><dd className="text-right font-semibold">{result.project_name}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Ticket number</dt><dd className="font-semibold">{result.ticket_number}</dd></div>
        </dl>
        <p className="mt-4 text-xs text-emerald-900">Keep your ticket number safe and present your ticket to the organiser or transport operator.</p>
      </section>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      <div>
        <label htmlFor="ticket-full-name" className="mb-1.5 block text-sm font-semibold">Full name</label>
        <input id="ticket-full-name" autoComplete="name" required minLength={2} maxLength={120} value={fullName} onChange={(event) => setFullName(event.target.value)} className="min-h-12 w-full rounded-xl border border-border bg-white px-3 text-sm outline-none focus:border-primary" placeholder="Enter your full name" />
      </div>
      <div>
        <label htmlFor="ticket-phone" className="mb-1.5 block text-sm font-semibold">Phone number</label>
        <input id="ticket-phone" type="tel" autoComplete="tel" required minLength={5} maxLength={30} value={phone} onChange={(event) => setPhone(event.target.value)} className="min-h-12 w-full rounded-xl border border-border bg-white px-3 text-sm outline-none focus:border-primary" placeholder="Enter your phone number" />
      </div>
      <div className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
        Please check your details carefully. Once submitted, the registration is locked and cannot be edited or deleted by the ticket holder.
      </div>
      <button type="submit" disabled={pending} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 py-3 text-sm font-bold text-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60">
        {pending ? "Registering ticket…" : "Register ticket"}
      </button>
    </form>
  );
}
