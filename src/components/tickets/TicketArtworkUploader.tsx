"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

export default function TicketArtworkUploader({
  projectId,
  currentPath,
}: {
  projectId: string;
  currentPath?: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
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
      setError("Artwork upload is unavailable right now.");
      setBusy(false);
      return;
    }
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Sign in again before uploading artwork.");
      const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
      const path = `${authData.user.id}/${projectId}/front.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("citymarket-ticket-artwork")
        .upload(path, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
      if (uploadError) throw uploadError;
      const { error: saveError } = await supabase.rpc("set_ticket_artwork", {
        p_project_id: projectId,
        p_object_path: path,
      });
      if (saveError) throw saveError;
      setMessage("Artwork saved privately to this ticket batch.");
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Artwork could not be uploaded. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-5 rounded-xl border border-border bg-white p-4">
      <h2 className="text-base font-bold">Ticket front artwork</h2>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        Optional JPG, PNG or WebP image, up to 5 MB. It is stored privately and printed on each ticket.
        {currentPath ? " Upload another image to replace the current artwork." : ""}
      </p>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="mt-3 block w-full text-sm"
        onChange={(event) => {
          const selected = event.target.files?.[0] ?? null;
          setError(null);
          setMessage(null);
          if (selected && (!ACCEPTED.includes(selected.type) || selected.size > MAX_BYTES)) {
            setFile(null);
            event.target.value = "";
            setError("Choose a JPG, PNG or WebP image no larger than 5 MB.");
            return;
          }
          setFile(selected);
        }}
      />
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
      {message ? <p role="status" className="mt-2 text-sm text-green-700">{message}</p> : null}
      <button
        type="button"
        disabled={!file || busy}
        onClick={() => void upload()}
        className="mt-3 min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-foreground disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? "Uploading artwork…" : "Upload / replace artwork"}
      </button>
    </section>
  );
}
