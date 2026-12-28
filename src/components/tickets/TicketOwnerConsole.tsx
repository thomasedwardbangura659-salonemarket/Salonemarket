"use client";

import { useState } from "react";
import Link from "next/link";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import PermanentDeleteButton from "@/components/tickets/PermanentDeleteButton";

export type OwnerTicketProject = {
  project_id: string;
  owner_id: string;
  owner_email: string;
  owner_name: string;
  project_type: "event" | "transport";
  project_name: string;
  requested_quantity: number;
  expires_at: string;
  project_status: "active" | "paused" | "cancelled";
  created_at: string;
  issued_count: number;
  registered_count: number;
  used_count: number;
  cancelled_count: number;
};

export default function TicketOwnerConsole({ projects }: { projects: OwnerTicketProject[] }) {
  const [rows, setRows] = useState(projects);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function changeStatus(projectId: string, status: "active" | "paused" | "cancelled") {
    if (busy) return;
    if (status === "cancelled" && !window.confirm("Cancel this entire ticket batch? All unused tickets will be cancelled. This cannot be undone.")) return;
    const reason = status === "cancelled" ? window.prompt("Reason for cancellation (optional):") ?? "" : "";
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { setError("Admin controls are unavailable."); return; }
    setBusy(projectId); setError(null); setMessage(null);
    try {
      const { error: rpcError } = await supabase.rpc("admin_set_ticket_project_status", {
        p_project_id: projectId, p_status: status, p_reason: reason,
      });
      if (rpcError) { setError(rpcError.message); return; }
      setRows(current => current.map(row => row.project_id === projectId ? {
        ...row, project_status: status,
        cancelled_count: status === "cancelled" ? row.cancelled_count + row.issued_count : row.cancelled_count,
        issued_count: status === "cancelled" ? 0 : row.issued_count,
      } : row));
      setMessage("Ticket batch updated.");
    } catch { setError("Could not update this ticket batch. Please try again."); }
    finally { setBusy(null); }
  }

  return (
    <section className="space-y-4">
      {message ? <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p> : null}
      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {rows.length === 0 ? <p className="rounded-xl border border-dashed border-border bg-white p-8 text-center text-sm text-muted">No ticket batches have been created yet.</p> : (
        <div className="space-y-3">
          {rows.map(row => (
            <article key={row.project_id} className="rounded-xl border border-border bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-primary-text">{row.project_type} · {row.project_status}</p>
                  <h2 className="mt-1 text-lg font-bold">{row.project_name}</h2>
                  <p className="mt-1 text-sm text-muted">{row.owner_name || "Unnamed organiser"} · {row.owner_email}</p>
                  <p className="mt-1 text-xs text-muted">Created {new Date(row.created_at).toLocaleString()} · Expires {new Date(row.expires_at).toLocaleString()}</p>
                </div>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold">{row.requested_quantity} tickets</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Issued" value={row.issued_count} />
                <Stat label="Registered" value={row.registered_count} />
                <Stat label="Used" value={row.used_count} />
                <Stat label="Cancelled" value={row.cancelled_count} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2"><Link href={`/tickets/batch/${row.project_id}`} className="inline-flex min-h-9 items-center rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold">Manage tickets</Link>
                <Link href={`/tickets/print/${row.project_id}`} className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 py-2 text-xs font-bold text-foreground">Download PDF</Link>
                <PermanentDeleteButton kind="batch" id={row.project_id} compact onDeleted={() => setRows(current => current.filter(item => item.project_id !== row.project_id))} />
                {row.project_status === "active" ? <button disabled={busy !== null} onClick={() => void changeStatus(row.project_id, "paused")} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50">{busy === row.project_id ? "Saving…" : "Pause batch"}</button> : null}
                {row.project_status === "paused" ? <button disabled={busy !== null} onClick={() => void changeStatus(row.project_id, "active")} className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 disabled:opacity-50">{busy === row.project_id ? "Saving…" : "Resume batch"}</button> : null}
                {row.project_status !== "cancelled" ? <button disabled={busy !== null} onClick={() => void changeStatus(row.project_id, "cancelled")} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 disabled:opacity-50">{busy === row.project_id ? "Saving…" : "Cancel batch"}</button> : null}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-lg font-bold tabular-nums">{value}</p></div>;
}
