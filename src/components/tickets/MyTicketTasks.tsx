"use client";

import { useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type WorkerTask = { id: string; title: string; description: string; status: string; priority: string; due_at: string | null; worker_update: string; created_at: string };

export default function MyTicketTasks({ initialTasks }: { initialTasks: WorkerTask[] }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [updates, setUpdates] = useState<Record<string,string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function save(task: WorkerTask, status: string) {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || busy) return;
    setBusy(task.id); setError(null); setNotice(null);
    try {
      const { error: rpcError } = await supabase.rpc("worker_update_platform_task", {
        p_task_id: task.id, p_status: status, p_update: updates[task.id] ?? task.worker_update ?? "",
      });
      if (rpcError) { setError(rpcError.message); return; }
      setTasks(current => current.map(item => item.id === task.id ? { ...item, status, worker_update: updates[task.id] ?? item.worker_update } : item));
      setNotice("Your task progress has been updated.");
    } catch { setError("Could not save your update. Please try again."); }
    finally { setBusy(null); }
  }

  return (
    <div className="space-y-4">
      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p> : null}
      {tasks.length === 0 ? <p className="rounded-xl border border-dashed border-border bg-white p-8 text-center text-sm text-muted">You have no tasks assigned at the moment.</p> : tasks.map(task => (
        <article key={task.id} className="space-y-3 rounded-xl border border-border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-bold">{task.title}</h2><p className="mt-1 text-xs text-muted">Assigned {new Date(task.created_at).toLocaleDateString()} · {task.due_at ? "Due "+new Date(task.due_at).toLocaleString() : "No deadline"}</p></div><span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold">{task.priority} · {task.status.replaceAll("_"," ")}</span></div>
          {task.description ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted">{task.description}</p> : null}
          <div><label htmlFor={"worker-update-"+task.id} className="mb-1 block text-sm font-semibold">Progress update for the owner</label><textarea id={"worker-update-"+task.id} rows={3} maxLength={2000} value={updates[task.id] ?? task.worker_update ?? ""} onChange={e=>setUpdates(current=>({...current,[task.id]:e.target.value}))} className="w-full rounded-lg border border-border px-3 py-2 text-sm" placeholder="Explain what you have completed or what is blocking you." /></div>
          <div className="flex flex-wrap items-center gap-2"><select aria-label={"Task status for "+task.title} value={task.status} onChange={e=>void save(task,e.target.value)} disabled={busy===task.id || task.status==="completed"} className="min-h-10 flex-1 rounded-lg border border-border bg-white px-3 text-sm disabled:opacity-60"><option value="assigned" disabled>Assigned</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="completed">Completed</option></select><button type="button" onClick={()=>void save(task,task.status==="assigned"?"in_progress":task.status)} disabled={busy===task.id || task.status==="completed"} className="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-foreground disabled:opacity-50">{busy===task.id?"Saving…":"Send update"}</button></div>
        </article>
      ))}
    </div>
  );
}
