"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export default function PermanentDeleteButton({
  kind,
  id,
  label = "Permanently delete",
  compact = false,
  onDeleted,
}: {
  kind: "ticket" | "batch";
  id: string;
  label?: string;
  compact?: boolean;
  onDeleted?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (busy) return;
    const target = kind === "batch" ? "this entire ticket batch" : "this ticket";
    const confirmed = window.confirm(
      `Permanently delete ${target}? This also permanently removes its registrations and scan history. This action cannot be undone.`
    );
    if (!confirmed) return;

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Delete controls are unavailable. Please refresh and try again.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const { error: rpcError } = await supabase.rpc(
        kind === "batch" ? "delete_ticket_project" : "delete_ticket",
        kind === "batch" ? { p_project_id: id } : { p_ticket_id: id }
      );
      if (rpcError) {
        setError(rpcError.message);
        return;
      }
      onDeleted?.();
      router.refresh();
    } catch {
      setError("The item could not be deleted. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void remove()}
        className={`min-h-9 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:cursor-wait disabled:opacity-50 ${compact ? "" : "sm:min-h-10"}`}
      >
        {busy ? "Deleting…" : label}
      </button>
      {error ? <span role="alert" className="max-w-xs text-xs text-red-700">{error}</span> : null}
    </span>
  );
}
