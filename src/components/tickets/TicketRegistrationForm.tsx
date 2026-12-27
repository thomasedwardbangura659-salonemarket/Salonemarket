"use client";

import { useEffect, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type TicketInfo = {
  found: boolean;
  ticket_number?: string;
  project_name?: string;
  project_type?: "event" | "transport";
  expires_at?: string;
  ticket_status?: "issued" | "used" | "expired" | "cancelled" | "paused";
  project_status?: "active" | "paused" | "cancelled";
  is_registered?: boolean;
};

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
  const [infoPending, setInfoPending] = useState(true);
  const [info, setInfo] = useState<TicketInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RegistrationResult | null>(null);

  useEffect(() => {
    let active = true;
    async function loadTicketInfo() {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        if (active) {
          setInfoError("Ticket information is temporarily unavailable. Please try again later.");
          setInfoPending(false);
        }
        return;
      }
      try {
        const { data, error: rpcError } = await supabase.rpc("get_ticket_public_info", {
          p_qr_token: token,
        });
        if (!active) return;
        if (rpcError || !data || data.found !== true) {
          setInfoError("This ticket could not be found. Please contact the organiser or transport operator.");
        } else {
          setInfo(data as TicketInfo);
        }
      } catch {
        if (active) setInfoError("We could not load this ticket. Check your internet connection and try again.");
      } finally {
        if (active) setInfoPending(false);
      }
    }
    void loadTicketInfo();
    return () => {
      active = false;
    };
  }, [token]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || result || !info || info.ticket_status !== "issued" || info.is_registered) return;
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
      setInfo((current) => current ? { ...current, is_registered: true } : current);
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

  if (infoPending) {
    return <p className="rounded-xl bg-gray-50 p-4 text-sm text-muted" role="status">Loading ticket information…</p>;
  }

  if (infoError || !info) {
    return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{infoError ?? "This ticket is unavailable."}</p>;
  }

  const unavailableMessage = info.ticket_status === "paused"
    ? "Ticket sales and registration for this batch are temporarily paused by CITYMarket."
    : info.ticket_status === "cancelled"
    ? "This ticket has been cancelled. Contact the organiser or transport operator."
    : info.ticket_status === "expired"
      ? "This ticket has expired and can no longer be registered."
      : info.ticket_status === "used"
        ? "This ticket has already been used."
        : info.is_registered
          ? "This ticket has already been registered. Registration cannot be changed."
          : null;

  return (
    <div className="space-y-5">
      <dl className="space-y-3 rounded-xl border border-border bg-gray-50 p-4 text-sm">
        <div className="flex justify-between gap-3"><dt className="text-muted">Event / service</dt><dd className="text-right font-semibold">{info.project_name}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted">Ticket number</dt><dd className="font-semibold">{info.ticket_number}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted">Ticket type</dt><dd className="font-semibold capitalize">{info.project_type}</dd></div>
        {info.expires_at ? <div className="flex justify-between gap-3"><dt className="text-muted">Expires</dt><dd className="text-right font-semibold">{new Date(info.expires_at).toLocaleString()}</dd></div> : null}
      </dl>
      {unavailableMessage ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{unavailableMessage}</p>
      ) : (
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
      )}
    </div>
  );
}
