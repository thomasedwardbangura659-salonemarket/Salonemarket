import type { Metadata } from "next";
import { requireFounderAccess } from "@/lib/admin-permissions";
import TicketOwnerConsole, { type OwnerTicketProject } from "@/components/tickets/TicketOwnerConsole";

export const metadata: Metadata = { title: "Ticket Control — CITYMarket Admin", robots: { index: false, follow: false } };

export default async function AdminTicketControlPage() {
  const { supabase } = await requireFounderAccess();
  const { data, error } = await supabase.rpc("admin_list_ticket_projects");
  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-primary-text">Founder-only controls</p>
        <h2 className="mt-1 text-2xl font-bold">CITYMarket ticket control</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">Oversee every event organiser and transport operator, monitor registrations and admission, and pause, resume or cancel any ticket batch. This area uses the existing protected founder account.</p>
      </header>
      {error ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Ticket owner controls are waiting for the additive ticket administration migration. No existing marketplace data is affected.</div> : <TicketOwnerConsole projects={(data ?? []) as OwnerTicketProject[]} />}
    </div>
  );
}
