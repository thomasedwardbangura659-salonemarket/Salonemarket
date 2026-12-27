"use client";

import { useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export type StaffOption = { staff_user_id: string; staff_full_name: string; staff_email: string; staff_roles: string[]; is_suspended?: boolean };
export type TaskRow = { id: string; title: string; description: string; assigned_to: string; status: string; priority: string; due_at: string | null; worker_update: string; created_at: string; completed_at: string | null };

export default function TicketTaskManager({ staff, initialTasks }: { staff: StaffOption[]; initialTasks: TaskRow[] }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignee, setAssignee] = useState(staff[0]?.staff_user_id ?? "");
  const [priority, setPriority] = useState("normal");
  const [dueAt, setDueAt] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!assignee) { setError("Appoint a worker in Founder Admin → Staff first."); return; }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { setError("Task management is unavailable."); return; }
    setPending(true); setError(null); setNotice(null);
    try {
      const { data, error: rpcError } = await supabase.rpc("admin_create_platform_task", {
        p_title: title.trim(), p_description: description.trim(),
        p_assigned_to: assignee, p_priority: priority,
        p_due_at: dueAt ? new Date(dueAt).toISOString() : null,
      });
      if (rpcError) { setError(rpcError.message); return; }
      const worker = staff.find(item => item.staff_user_id === assignee);
      setTasks(current => [{ id: data, title: title.trim(), description: description.trim(), assigned_to: assignee, status: "assigned", priority, due_at: dueAt ? new Date(dueAt).toISOString() : null, worker_update: "", created_at: new Date().toISOString(), completed_at: null, worker_name: worker?.staff_full_name } as TaskRow, ...current]);
      setTitle(""); setDescription(""); setDueAt(""); setNotice("Task assigned to worker.");
    } catch { setError("Could not assign this task. Please try again."); }
    finally { setPending(false); }
  }

  async function setTaskStatus(task: TaskRow, status: string) {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setError(null); setNotice(null);
    const worker = staff.find(item => item.staff_user_id === task.assigned_to);
    const { error: rpcError } = await supabase.rpc("admin_update_platform_task", {
      p_task_id: task.id, p_title: task.title, p_description: task.description,
      p_assigned_to: task.assigned_to, p_status: status, p_priority: task.priority,
      p_due_at: task.due_at,
    });
    if (rpcError) { setError(rpcError.message); return; }
    setTasks(current => current.map(item => item.id === task.id ? { ...item, status, worker_name: worker?.staff_full_name } as TaskRow : item));
    setNotice("Task updated.");
  }

  return (
    <div className="space-y-5">
      <form onSubmit={createTask} className="space-y-4 rounded-xl border border-border bg-white p-5">
        <h2 className="text-base font-bold">Assign a new task</h2>
        <div><label htmlFor="work-title" className="mb-1 block text-sm font-semibold">Task title</label><input id="work-title" required minLength={3} maxLength={160} value={title} onChange={e => setTitle(e.target.value)} className="min-h-11 w-full rounded-lg border border-border px-3 text-sm" placeholder="e.g. Review ticket organiser applications" /></div>
        <div><label htmlFor="work-description" className="mb-1 block text-sm font-semibold">Instructions</label><textarea id="work-description" maxLength={3000} rows={4} value={description} onChange={e => setDescription(e.target.value)} className="w-full rounded-lg border border-border px-3 py-2 text-sm" placeholder="Explain what needs to be done and what result you expect." /></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="work-assignee" className="mb-1 block text-sm font-semibold">Assign to worker</label><select id="work-assignee" required value={assignee} onChange={e => setAssignee(e.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-white px-2 text-sm">{staff.length === 0 ? <option value="">No workers appointed</option> : staff.map(person => <option key={person.staff_user_id} value={person.staff_user_id}>{person.staff_full_name || person.staff_email} ({person.staff_roles.join(", ")})</option>)}</select></div>
          <div><label htmlFor="work-priority" className="mb-1 block text-sm font-semibold">Priority</label><select id="work-priority" value={priority} onChange={e => setPriority(e.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-white px-2 text-sm"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
          <div><label htmlFor="work-due" className="mb-1 block text-sm font-semibold">Deadline</label><input id="work-due" type="datetime-local" value={dueAt} onChange={e => setDueAt(e.target.value)} className="min-h-11 w-full rounded-lg border border-border px-2 text-sm" /></div>
        </div>
        <button disabled={pending || staff.length === 0} className="min-h-11 rounded-lg bg-primary px-5 py-2 text-sm font-bold text-foreground disabled:opacity-50">{pending ? "Assigning…" : "Assign task"}</button>
      </form>
      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p> : null}
      <section className="space-y-3">
        <h2 className="text-base font-bold">Assigned work ({tasks.length})</h2>
        {tasks.length === 0 ? <p className="rounded-xl border border-dashed border-border bg-white p-6 text-center text-sm text-muted">No tasks assigned yet.</p> : tasks.map(task => (
          <article key={task.id} className="rounded-xl border border-border bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{task.title}</h3><p className="mt-1 text-xs text-muted">Worker: {(task as TaskRow & {worker_name?:string}).worker_name || staff.find(x=>x.staff_user_id===task.assigned_to)?.staff_email || task.assigned_to}</p></div><span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold">{task.priority} · {task.status.replaceAll("_"," ")}</span></div>
            {task.description ? <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{task.description}</p> : null}
            {task.worker_update ? <p className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-950"><strong>Worker update:</strong> {task.worker_update}</p> : null}
            <div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-xs text-muted">{task.due_at ? "Due "+new Date(task.due_at).toLocaleString() : "No deadline"}</span><select aria-label={"Update status for "+task.title} value={task.status} onChange={e=>void setTaskStatus(task,e.target.value)} className="ml-auto min-h-9 rounded-lg border border-border bg-white px-2 text-xs"><option value="assigned">Assigned</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="completed">Completed</option></select></div>
          </article>
        ))}
      </section>
    </div>
  );
}
