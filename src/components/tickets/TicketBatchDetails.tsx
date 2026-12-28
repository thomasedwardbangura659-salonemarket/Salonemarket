"use client";

import Link from "next/link";
import { useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import PermanentDeleteButton from "@/components/tickets/PermanentDeleteButton";

export type BatchTicketRow = {
  id: string; ticket_number: string; status: string; created_at: string;
  used_at: string | null; cancelled_at: string | null; cancellation_reason: string | null;
  registrant_name: string | null; registrant_phone: string | null; registered_at: string | null;
  scan_count: number; last_scanned_at: string | null;
};
export type BatchProjectInfo = {
  id: string; project_name: string; project_type: "event" | "transport";
  requested_quantity: number; expires_at: string; status: string; owner_name?: string; owner_email?: string;
};

export default function TicketBatchDetails({ project, initialTickets }: { project: BatchProjectInfo; initialTickets: BatchTicketRow[] }) {
  const [tickets, setTickets] = useState(initialTickets);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function cancel(ticket: BatchTicketRow) {
    if (busy || ticket.status === "used" || ticket.status === "cancelled") return;
    if (!window.confirm(`Cancel ticket ${ticket.ticket_number}? This cannot be undone.`)) return;
    const reason = window.prompt("Cancellation reason (optional):") ?? "";
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { setError("Ticket controls are unavailable."); return; }
    setBusy(ticket.id); setError(null); setNotice(null);
    try {
      const { error: rpcError } = await supabase.rpc("cancel_ticket", { p_ticket_id: ticket.id, p_reason: reason });
      if (rpcError) { setError(rpcError.message); return; }
      setTickets(current => current.map(row => row.id === ticket.id ? { ...row, status: "cancelled", cancelled_at: new Date().toISOString(), cancellation_reason: reason } : row));
      setNotice(`Ticket ${ticket.ticket_number} has been cancelled.`);
    } catch { setError("Could not cancel this ticket. Please try again."); }
    finally { setBusy(null); }
  }

  const registered = tickets.filter(ticket => ticket.registrant_name).length;
  const used = tickets.filter(ticket => ticket.status === "used").length;
  const cancelled = tickets.filter(ticket => ticket.status === "cancelled").length;

  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Tickets" value={tickets.length} />
        <Metric label="Registered" value={registered} />
        <Metric label="Used" value={used} />
        <Metric label="Cancelled" value={cancelled} />
      </section>
      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Link href={`/tickets/print/${project.id}`} className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 text-sm font-bold text-foreground">Download PDF</Link>
        <Link href="/tickets/dashboard" className="inline-flex min-h-11 items-center rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold">Back to dashboard</Link>
      </div>
      <section className="space-y-3">
        <div><h2 className="text-lg font-bold">Individual tickets</h2><p className="text-xs text-muted">Registered attendee/passenger details and scan history are visible only to the ticket organiser and CITYMarket founder.</p></div>
        {tickets.map(ticket => (
          <article key={ticket.id} className="rounded-xl border border-border bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><p className="font-mono text-sm font-bold">{ticket.ticket_number}</p><p className="mt-1 text-xs text-muted">Issued {new Date(ticket.created_at).toLocaleString()}</p></div>
              {ticket.status === "used" ? (
                <div className="flex items-center gap-2 rounded-xl border-2 border-red-300 bg-red-50 px-3 py-2 text-red-800">
                  <span aria-hidden="true" className="text-5xl font-black leading-none">×</span>
                  <span className="text-xs font-extrabold uppercase tracking-wide">Used — not valid again</span>
                </div>
              ) : <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${ticket.status === "cancelled" ? "bg-gray-200 text-gray-800" : "bg-emerald-100 text-emerald-800"}`}>{ticket.status}</span>}
            </div>
            {ticket.status === "used" && ticket.used_at ? <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">Used on: {new Date(ticket.used_at).toLocaleString()}</p> : null}
            {ticket.registrant_name ? (
              <div className="mt-3 rounded-lg bg-gray-50 p-3 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Registered holder</p>
                <p className="mt-1 font-semibold">{ticket.registrant_name}</p>
                <p className="text-muted">{ticket.registrant_phone}</p>
                {ticket.registered_at ? <p className="mt-1 text-xs text-muted">Registered {new Date(ticket.registered_at).toLocaleString()}</p> : null}
              </div>
            ) : <p className="mt-3 text-xs text-muted">Not registered yet.</p>}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>{ticket.scan_count} scan attempt{ticket.scan_count === 1 ? "" : "s"}{ticket.last_scanned_at ? ` · Last ${new Date(ticket.last_scanned_at).toLocaleString()}` : ""}</span>
              {ticket.used_at ? <span>Admitted {new Date(ticket.used_at).toLocaleString()}</span> : null}
            </div>
            {ticket.cancellation_reason ? <p className="mt-2 text-xs text-red-700">Cancellation reason: {ticket.cancellation_reason}</p> : null}
            {ticket.status !== "used" && ticket.status !== "cancelled" ? <button type="button" disabled={busy !== null || project.status === "cancelled"} onClick={() => void cancel(ticket)} className="mt-3 mr-2 min-h-9 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 disabled:opacity-50">{busy === ticket.id ? "Cancelling…" : "Cancel ticket"}</button> : null}
            <div className="mt-3"><PermanentDeleteButton kind="ticket" id={ticket.id} onDeleted={() => setTickets(current => current.filter(item => item.id !== ticket.id))} /></div>
          </article>
        ))}
      </section>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-xl border border-border bg-white p-4"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums">{value}</p></div>;
}
