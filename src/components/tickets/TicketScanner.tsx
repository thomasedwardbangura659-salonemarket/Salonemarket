"use client";

import { useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type ScanResult = {
  result: "valid" | "already_used" | "expired" | "cancelled" | "not_registered" | "invalid" | "project_paused";
  ticket_number?: string;
  project_name?: string;
  project_type?: "event" | "transport";
  ticket_holder?: string | null;
  ticket_holder_phone?: string | null;
  expiry?: string;
  used_at?: string | null;
};

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

export default function TicketScanner() {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);

  async function scan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    setResult(null);
    const token = value.match(UUID_PATTERN)?.[0];
    if (!token) {
      setError("Enter or paste a valid CTMarket ticket QR link or token.");
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("The scanner is temporarily unavailable.");
      return;
    }
    setPending(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("scan_ticket", { p_qr_token: token });
      if (rpcError) setError(rpcError.message || "The ticket could not be checked.");
      else {
        setResult(data as ScanResult);
        setValue("");
      }
    } catch {
      setError("Could not reach CTMarket. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  const accepted = result?.result === "valid";
  const denied = result && !accepted;

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-sm sm:p-7">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-primary-text">Owner-only ticket scanner</p>
        <h2 className="mt-1 text-xl font-bold">Verify a ticket</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">Paste the QR registration link or its token. Only the organiser or transport operator who created the ticket can approve it.</p>
      </div>
      <form onSubmit={scan} className="space-y-3">
        <label htmlFor="ticket-scan-value" className="block text-sm font-semibold">Ticket QR link or token</label>
        <input id="ticket-scan-value" autoComplete="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} className="min-h-12 w-full rounded-xl border border-border bg-white px-3 font-mono text-sm outline-none focus:border-primary" placeholder="Paste ticket link or QR token" />
        {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
        <button type="submit" disabled={pending} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-foreground px-5 py-3 text-sm font-bold text-white hover:bg-foreground/90 disabled:opacity-60">{pending ? "Checking ticket…" : "Verify ticket"}</button>
      </form>
      {accepted ? (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5" role="status" aria-live="polite">
          <p className="text-sm font-bold uppercase tracking-wider text-emerald-800">✓ Valid — admission approved</p>
          <p className="mt-1 text-xl font-bold text-emerald-950">{result.ticket_number}</p>
          <p className="mt-1 text-sm text-emerald-900">{result.project_name}</p>
          <dl className="mt-4 space-y-2 text-sm text-emerald-950">
            <div className="flex justify-between gap-3"><dt>Registered holder</dt><dd className="text-right font-semibold">{result.ticket_holder || "Not provided"}</dd></div>
            <div className="flex justify-between gap-3"><dt>Phone</dt><dd className="text-right font-semibold">{result.ticket_holder_phone || "Not provided"}</dd></div>
            <div className="flex justify-between gap-3"><dt>Expiry</dt><dd className="text-right">{result.expiry ? new Date(result.expiry).toLocaleString() : "—"}</dd></div>
          </dl>
        </div>
      ) : null}
      {denied ? (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-5 text-red-950" role="alert" aria-live="assertive">
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-4 border-red-600 text-4xl font-black text-red-700" aria-hidden="true">×</span>
            <div><p className="text-sm font-bold uppercase tracking-wider">Admission not approved</p><p className="mt-1 text-lg font-bold">{result.result.replaceAll("_", " ")}</p></div>
          </div>
          {result.ticket_number ? <p className="mt-4 font-mono text-sm font-bold">{result.ticket_number}</p> : null}
          {result.project_name ? <p className="mt-1 text-sm">{result.project_name}</p> : null}
          {result.ticket_holder ? <p className="mt-2 text-sm">Registered holder: <strong>{result.ticket_holder}</strong></p> : null}
          {result.used_at ? <p className="mt-1 text-sm">Previously used: {new Date(result.used_at).toLocaleString()}</p> : null}
          {result.expiry ? <p className="mt-1 text-sm">Expiry: {new Date(result.expiry).toLocaleString()}</p> : null}
          {result.result === "already_used" ? <p className="mt-2 text-xs font-semibold">This ticket has already been accepted. Do not admit again.</p> : null}
          {result.result === "project_paused" ? <p className="mt-2 text-xs font-semibold">This ticket batch is paused by CITYMarket. Contact the organiser.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
