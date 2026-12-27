import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import TicketBatchDetails, { type BatchProjectInfo, type BatchTicketRow } from "@/components/tickets/TicketBatchDetails";
import TicketArtworkUploader from "@/components/tickets/TicketArtworkUploader";

export const metadata: Metadata = { title: "Manage Ticket Batch — CTMarket", robots: { index: false, follow: false } };

export default async function TicketBatchDetailsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { supabase, user } = await requireUser("/tickets/dashboard");
  const { projectId } = await params;
  let project: BatchProjectInfo | null = null;
  let tickets: BatchTicketRow[] = [];
  let artworkPath: string | null = null;
  const founder = await supabase.rpc("is_founder");

  if (!founder.error && founder.data === true) {
    const result = await supabase.rpc("admin_get_ticket_batch_details", { p_project_id: projectId });
    if (!result.error && result.data?.project) {
      project = result.data.project as BatchProjectInfo;
      const details = result.data.project.details as Record<string, unknown> | undefined;
      artworkPath = typeof details?.artwork_path === "string" ? details.artwork_path : null;
      tickets = (result.data.tickets ?? []) as BatchTicketRow[];
    }
  }

  if (!project) {
    const { data } = await supabase.from("ticket_projects")
      .select("id,project_name,project_type,requested_quantity,expires_at,status,owner_id,details")
      .eq("id", projectId).eq("owner_id", user.id).maybeSingle();
    if (!data) notFound();
    project = data as BatchProjectInfo;
    const details = data.details as Record<string, unknown> | null;
    artworkPath = typeof details?.artwork_path === "string" ? details.artwork_path : null;
    const { data: ticketRows } = await supabase.from("tickets")
      .select("id,ticket_number,status,created_at,used_at,cancelled_at,cancellation_reason")
      .eq("project_id", projectId).eq("owner_id", user.id).order("ticket_number");
    const ids = (ticketRows ?? []).map(row => row.id);
    const [registrations, scans] = ids.length ? await Promise.all([
      supabase.from("ticket_registrations").select("ticket_id,full_name,phone,registered_at").in("ticket_id", ids),
      supabase.from("ticket_scans").select("ticket_id,scanned_at").in("ticket_id", ids).order("scanned_at", { ascending: false }),
    ]) : [{ data: [] }, { data: [] }];
    const registrationMap = new Map((registrations.data ?? []).map(row => [row.ticket_id, row]));
    const scanMap = new Map<string, { count: number; last: string | null }>();
    for (const scan of scans.data ?? []) {
      const current = scanMap.get(scan.ticket_id) ?? { count: 0, last: scan.scanned_at };
      current.count += 1;
      if (!current.last || scan.scanned_at > current.last) current.last = scan.scanned_at;
      scanMap.set(scan.ticket_id, current);
    }
    tickets = (ticketRows ?? []).map(row => {
      const registration = registrationMap.get(row.id);
      const scan = scanMap.get(row.id);
      return {
        ...row,
        registrant_name: registration?.full_name ?? null,
        registrant_phone: registration?.phone ?? null,
        registered_at: registration?.registered_at ?? null,
        scan_count: scan?.count ?? 0,
        last_scanned_at: scan?.last ?? null,
      } as BatchTicketRow;
    });
  }

  if (!project) notFound();
  return (
    <main className="min-h-[70vh] bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-4xl">
        <Link href="/tickets/dashboard" className="text-sm font-semibold text-primary-text underline">← My ticket dashboard</Link>
        <header className="my-5">
          <p className="text-xs font-bold uppercase tracking-widest text-primary-text">CTMarket Tickets · {project.project_type}</p>
          <h1 className="mt-1 text-2xl font-bold">{project.project_name}</h1>
          <p className="mt-2 text-sm text-muted">{project.requested_quantity} tickets · Expires {new Date(project.expires_at).toLocaleString()} · Batch status: {project.status}</p>
        </header>
        <TicketArtworkUploader projectId={projectId} currentPath={artworkPath} />
        <TicketBatchDetails project={project} initialTickets={tickets} />
      </div>
    </main>
  );
}
