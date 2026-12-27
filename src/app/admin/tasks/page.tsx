import type { Metadata } from "next";
import { requireFounderAccess } from "@/lib/admin-permissions";
import TicketTaskManager, { type StaffOption, type TaskRow } from "@/components/tickets/TicketTaskManager";

export const metadata: Metadata = { title: "Worker Tasks — CITYMarket Admin", robots: { index: false, follow: false } };

export default async function AdminTicketTasksPage() {
  const { supabase } = await requireFounderAccess();
  const [staffResult, tasksResult] = await Promise.all([
    supabase.rpc("admin_list_staff_detailed"),
    supabase.from("platform_tasks").select("id,title,description,assigned_to,status,priority,due_at,worker_update,created_at,completed_at").order("created_at", { ascending: false }).limit(200),
  ]);
  const staff = ((staffResult.data ?? []) as StaffOption[]).filter(person =>
    !person.is_suspended && (person.staff_roles ?? []).some(role => ["admin", "staff", "support"].includes(role))
  );
  const error = staffResult.error || tasksResult.error;
  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-primary-text">Founder-only management</p>
        <h2 className="mt-1 text-2xl font-bold">Assign work to your team</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">Give a worker clear instructions, choose priority and deadline, and monitor their progress. Only staff accounts appointed in Founder Admin → Staff can be assigned tasks.</p>
      </header>
      {error ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Worker task management is waiting for the additive ticket administration migration and the staff directory service.</div> : <TicketTaskManager staff={staff} initialTasks={(tasksResult.data ?? []) as TaskRow[]} />}
    </div>
  );
}
