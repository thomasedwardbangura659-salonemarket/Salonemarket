"use client";

import { useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type EvidenceItem = {
  id: string;
  evidence_kind: string;
  storage_path: string;
  description: string | null;
  created_at: string;
};

export default function DisputeEvidenceList({ items }: { items: EvidenceItem[] }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function openEvidence(item: EvidenceItem) {
    if (busyId) return;
    setBusyId(item.id);
    setError(null);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Private evidence is unavailable right now.");
      setBusyId(null);
      return;
    }
    try {
      const { data, error: urlError } = await supabase.storage
        .from("citymarket-dispute-evidence")
        .createSignedUrl(item.storage_path, 120);
      if (urlError || !data?.signedUrl) throw urlError ?? new Error("Could not open evidence.");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch {
      setError("This evidence could not be opened. Please refresh or contact CITYMarket support.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-white p-4">
      <h3 className="text-sm font-semibold">Supporting evidence ({items.length})</h3>
      {items.length ? (
        <ul className="mt-2 divide-y divide-border">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">{item.evidence_kind.replaceAll("_", " ")}</p>
                {item.description ? <p className="text-xs text-muted">{item.description}</p> : null}
                <p className="text-xs text-muted">{new Date(item.created_at).toLocaleString()}</p>
              </div>
              <button type="button" disabled={Boolean(busyId)} onClick={() => void openEvidence(item)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-50">
                {busyId === item.id ? "Opening…" : "View file"}
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-xs text-muted">No evidence has been uploaded yet.</p>}
      {error ? <p role="alert" className="mt-2 text-xs text-red-700">{error}</p> : null}
    </section>
  );
}
