import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import MyTicketTasks from "@/components/tickets/MyTicketTasks";

export const metadata: Metadata = { title: "My Work Tasks — CITYMarket", robots: { index: false, follow: false } };

export default async function MyWorkTasksPage() {
  const { supabase, user } = await requireUser("/my-tasks");
  const { data, error } = await supabase.from("ticket_work_tasks").select("id,title,description,status,priority,due_at,worker_update,created_at").eq("assigned_to", user.id).order("created_at", { ascending: false });
  return (
    <main className="min-h-[70vh] bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <Link href="/account" className="text-sm font-semibold text-primary-text underline">← My account</Link>
        <p className="mt-5 text-xs font-bold uppercase tracking-widest text-primary-text">CITYMarket team workspace</p>
        <h1 className="mt-1 text-2xl font-bold">My assigned tasks</h1>
        <p className="mt-2 text-sm text-muted">Review instructions, update progress and report completed work to the platform owner.</p>
        {error ? <p role="alert" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Your task list is not available yet. The task-management migration may not have been applied.</p> : <div className="mt-5"><MyTicketTasks initialTasks={(data ?? []) as Parameters<typeof MyTicketTasks>[0]["initialTasks"]} /></div>}
      </div>
    </main>
  );
}
