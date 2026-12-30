"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

const ACCEPTED: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/plain": "txt",
};
const MAX_BYTES = 10 * 1024 * 1024;

export default function DisputeEvidenceUploader({ disputeId }: { disputeId: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState("product_photo");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload() {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Evidence upload is unavailable right now.");
      setBusy(false);
      return;
    }
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Sign in again before uploading evidence.");
      const extension = ACCEPTED[file.type];
      const path = `${disputeId}/${authData.user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("citymarket-dispute-evidence")
        .upload(path, file, { upsert: false, contentType: file.type, cacheControl: "3600" });
      if (uploadError) throw uploadError;
      const { error: saveError } = await supabase.rpc("order_dispute_add_evidence", {
        p_dispute_id: disputeId,
        p_evidence_kind: kind,
        p_storage_path: path,
        p_description: description.trim() || null,
      });
      if (saveError) throw new Error("The file uploaded, but its evidence record could not be saved. Please contact CITYMarket support and provide the case ID.");
      setMessage("Evidence uploaded securely to this dispute.");
      setFile(null);
      setDescription("");
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Evidence could not be uploaded. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-white p-4">
      <h3 className="text-sm font-semibold">Add supporting evidence</h3>
      <p className="mt-1 text-xs text-muted">JPG, PNG, WebP, PDF or TXT, up to 10 MB. Evidence is private and available only to the buyer, seller and authorised CITYMarket administrators.</p>
      <label className="mt-3 block text-sm font-medium">Evidence type
        <select value={kind} onChange={(event) => setKind(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-border bg-white px-3">
          <option value="product_photo">Product photo</option>
          <option value="delivery_photo">Delivery photo</option>
          <option value="message">Message or conversation</option>
          <option value="order_record">Order or transaction record</option>
          <option value="seller_description">Seller description</option>
          <option value="other">Other evidence</option>
        </select>
      </label>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf,text/plain"
        className="mt-3 block w-full text-sm"
        onChange={(event) => {
          const selected = event.target.files?.[0] ?? null;
          setError(null);
          setMessage(null);
          if (selected && (!ACCEPTED[selected.type] || selected.size > MAX_BYTES)) {
            setFile(null);
            event.target.value = "";
            setError("Choose a supported JPG, PNG, WebP, PDF or TXT file no larger than 10 MB.");
            return;
          }
          setFile(selected);
        }}
      />
      <label className="mt-3 block text-sm font-medium">Short description (optional)
        <input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} className="mt-1 min-h-10 w-full rounded-lg border border-border px-3 text-sm" placeholder="What does this file show?" />
      </label>
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
      {message ? <p role="status" className="mt-2 text-sm text-green-700">{message}</p> : null}
      <button type="button" disabled={!file || busy} onClick={() => void upload()} className="mt-3 min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? "Uploading evidence…" : "Upload evidence"}
      </button>
    </section>
  );
}
