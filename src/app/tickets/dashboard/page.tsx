import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import PermanentDeleteButton from "@/components/tickets/PermanentDeleteButton";

export const metadata: Metadata = {
  title: "My Tickets Dashboard — CTMarket",
  description: "Manage your CTMarket event and transport ticket batches.",
};

type TicketProject = {
  id: string;
  project_type: "event" | "transport";
  project_name: string;
  requested_quantity: number;
  expires_at: string;
  created_at: string;
  design_key: string;
  background_color: string;
  has_back_design: boolean;
};

export default async function TicketDashboardPage() {
  const { supabase, user } = await requireUser("/tickets/dashboard");
  const { data, error } = await supabase
    .from("ticket_projects")
    .select("id, project_type, project_name, requested_quantity, expires_at, created_at, design_key, background_color, has_back_design")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  const projects = (data ?? []) as TicketProject[];
  const projectIds = projects.map(project => project.id);
  const { data: ticketRows } = projectIds.length
    ? await supabase.from("tickets").select("id,project_id,status").eq("owner_id", user.id).in("project_id", projectIds)
    : { data: [] };
  const ticketIds = (ticketRows ?? []).map(ticket => ticket.id);
  const { data: registrationRows } = ticketIds.length
    ? await supabase.from("ticket_registrations").select("ticket_id").in("ticket_id", ticketIds)
    : { data: [] };
  const registeredIds = new Set((registrationRows ?? []).map(row => row.ticket_id));
  const statsByProject = new Map<string, { issued: number; registered: number; used: number; unused: number; cancelled: number }>();
  for (const project of projects) statsByProject.set(project.id, { issued: 0, registered: 0, used: 0, unused: 0, cancelled: 0 });
  for (const ticket of ticketRows ?? []) {
    const stats = statsByProject.get(ticket.project_id);
    if (!stats) continue;
    stats.issued += 1;
    if (registeredIds.has(ticket.id)) stats.registered += 1;
    if (ticket.status === "used") stats.used += 1;
    else if (ticket.status === "cancelled") stats.cancelled += 1;
    else stats.unused += 1;
  }

  return (
    <main className="min-h-[70vh] bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-primary-text">CTMarket Tickets</p>
            <h1 className="mt-1 text-2xl font-bold">My ticket dashboard</h1>
            <p className="mt-1 text-sm text-muted">Your event and transport ticket batches are private to your account.</p>
          </div>
          <div className="flex flex-wrap gap-2"><Link href="/tickets/scanner" className="inline-flex min-h-12 items-center rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-800">📷 Scan &amp; Validate Tickets</Link><Link href="/tickets/create" className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-foreground hover:bg-primary-hover">Create unique ticket</Link><Link href="/tickets" className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-foreground hover:bg-primary-hover">Ticket services</Link></div>
        </div>

        <section className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:flex sm:items-center sm:justify-between sm:gap-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-800">For ticket creators and organisers</p>
            <h2 className="mt-1 text-lg font-bold text-emerald-950">Scan &amp; validate at the entrance</h2>
            <p className="mt-1 max-w-2xl text-sm text-emerald-900">Open your phone camera, scan a ticket QR code and approve admission. Used tickets are rejected automatically and show when they were first accepted.</p>
          </div>
          <Link href="/tickets/scanner" className="mt-4 inline-flex min-h-12 shrink-0 items-center justify-center rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800 sm:mt-0">Open ticket scanner</Link>
        </section>

        {error ? (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            We could not load your ticket batches. Please refresh the page. If the problem continues, contact CITYMarket support.
          </div>
        ) : projects.length === 0 ? (
          <section className="mt-6 rounded-2xl border border-dashed border-border bg-white p-8 text-center">
            <h2 className="text-lg font-semibold">You have not created any ticket batches yet</h2>
            <p className="mt-2 text-sm text-muted">Ticket creation is free and open to every signed-in CITYMarket user. You do not need founder approval. Create your first event or transport batch whenever you are ready.</p>
            <Link href="/tickets/create" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-foreground hover:bg-primary-hover">Create your first ticket batch</Link>
          </section>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {projects.map((project) => (
              <article key={project.id} className="rounded-2xl border border-border bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold capitalize text-orange-800">{project.project_type}</span>
                  <span className="text-xs text-muted">{project.requested_quantity} tickets</span>
                </div>
                <h2 className="mt-3 text-lg font-bold">{project.project_name}</h2>
                <p className="mt-2 text-xs text-muted">Expires {new Date(project.expires_at).toLocaleString()}</p>
                <p className="mt-1 text-xs text-muted">Created {new Date(project.created_at).toLocaleDateString()}</p>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <DashboardStat label="Issued" value={statsByProject.get(project.id)?.issued ?? 0} />
                  <DashboardStat label="Registered" value={statsByProject.get(project.id)?.registered ?? 0} />
                  <DashboardStat label="Used / admitted" value={statsByProject.get(project.id)?.used ?? 0} />
                  <DashboardStat label="Unused" value={statsByProject.get(project.id)?.unused ?? 0} />
                  <DashboardStat label="Cancelled" value={statsByProject.get(project.id)?.cancelled ?? 0} />
                </div>
                <Link href={`/tickets/batch/${project.id}`} className="mt-3 mr-2 inline-flex min-h-10 items-center rounded-lg border border-border bg-white px-4 py-2 text-xs font-semibold">Manage tickets</Link>
                <Link href={`/tickets/print/${project.id}`} className="mt-3 mr-2 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 py-2 text-xs font-bold text-foreground hover:bg-primary-hover">Download PDF</Link>
                <PermanentDeleteButton kind="batch" id={project.id} />
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

function DashboardStat({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-lg font-bold tabular-nums">{value}</p></div>;
}
