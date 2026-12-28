"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type ScanResult = {
  result: "valid" | "already_used" | "expired" | "cancelled" | "not_registered" | "invalid" | "project_paused";
  ticket_number?: string;
  project_name?: string;
  project_type?: "event" | "transport";
  ticket_holder?: string | null;
  ticket_holder_phone?: string | null;
  organiser_name?: string | null;
  expiry?: string;
  used_at?: string | null;
};

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

export default function TicketScanner() {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [cameraState, setCameraState] = useState<"off" | "starting" | "scanning">("off");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);

  function stopCamera() {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraState("off");
  }

  async function startCamera() {
    if (cameraState !== "off") return;
    setCameraError(null);
    const Detector = (window as Window & { BarcodeDetector?: new (options: { formats: string[] }) => { detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("This browser does not support camera QR scanning. You can still paste the ticket link or token below.");
      return;
    }
    setCameraState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      streamRef.current = stream;
      if (!videoRef.current) { stopCamera(); return; }
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      const detector = new Detector({ formats: ["qr_code"] });
      setCameraState("scanning");
      const detectFrame = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes.length > 0) {
            const match = codes[0].rawValue.match(UUID_PATTERN);
            if (match) {
              const captured = match[0];
              setValue(codes[0].rawValue);
              stopCamera();
              setCameraError("QR captured. Checking ticket automatically…");
              void verifyToken(captured);
              return;
            }
          }
        } catch { /* Wait for the next camera frame. */ }
        frameRef.current = requestAnimationFrame(() => { void detectFrame(); });
      };
      frameRef.current = requestAnimationFrame(() => { void detectFrame(); });
    } catch {
      stopCamera();
      setCameraError("Camera access was blocked or unavailable. Allow camera permission or paste the ticket link instead.");
    }
  }

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  async function verifyToken(rawToken: string) {
    if (pending) return;
    setError(null);
    setResult(null);
    const token = rawToken.match(UUID_PATTERN)?.[0];
    if (!token) {
      setError("Enter or scan a valid CITYMarket ticket QR link or token.");
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("The scanner is temporarily unavailable.");
      return;
    }
    setPending(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("scan_ticket", { p_qr_token: token });
      if (rpcError) setError(rpcError.message || "The ticket could not be checked.");
      else {
        setResult(data as ScanResult);
        setValue("");
        setCameraError(null);
      }
    } catch {
      setError("Could not reach CITYMarket. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function scan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await verifyToken(value);
  }

  const accepted = result?.result === "valid";
  const denied = result && !accepted;

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-sm sm:p-7">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-primary-text">Creator & organiser scanner</p>
        <h2 className="mt-1 text-xl font-bold">Verify a ticket</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">Scan the QR code with your camera or paste its registration link. You can validate tickets from batches you created. Each valid ticket is accepted only once.</p>
      </div>
      <div className="space-y-2">
        {cameraState === "off" ? <button type="button" onClick={() => void startCamera()} className="min-h-11 rounded-lg border border-primary px-4 py-2 text-sm font-semibold text-primary-text">Open camera to scan QR</button> : <button type="button" onClick={stopCamera} className="min-h-11 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800">Stop camera</button>}
        {cameraState !== "off" ? <video ref={videoRef} muted playsInline className="max-h-72 w-full rounded-xl bg-black object-cover" aria-label="Live QR scanner camera" /> : null}
        {cameraState === "starting" ? <p role="status" className="text-xs text-muted">Starting camera…</p> : null}
        {cameraState === "scanning" ? <p role="status" className="text-xs text-muted">Point your camera at a CITYMarket ticket QR code.</p> : null}
        {cameraError ? <p role="status" className="rounded-lg bg-blue-50 p-3 text-xs text-blue-950">{cameraError}</p> : null}
      </div>
      <form onSubmit={scan} className="space-y-3">
        <label htmlFor="ticket-scan-value" className="block text-sm font-semibold">Ticket QR link or token</label>
        <input id="ticket-scan-value" autoComplete="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} className="min-h-12 w-full rounded-xl border border-border bg-white px-3 font-mono text-sm outline-none focus:border-primary" placeholder="Paste ticket link or QR token" />
        {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
        <button type="submit" disabled={pending} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-foreground px-5 py-3 text-sm font-bold text-white hover:bg-foreground/90 disabled:opacity-60">{pending ? "Checking ticket…" : "Verify ticket"}</button>
      </form>
      {accepted ? (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5" role="status" aria-live="polite">
          <p className="text-sm font-bold uppercase tracking-wider text-emerald-800">✓ Valid — admission approved</p>
          <p className="mt-1 text-xl font-bold text-emerald-950">{result.ticket_number}</p>
          <p className="mt-1 text-sm text-emerald-900">{result.project_name}</p>
          {result.organiser_name ? <p className="mt-1 text-xs text-emerald-900">Organiser: {result.organiser_name}</p> : null}
          <dl className="mt-4 space-y-2 text-sm text-emerald-950">
            <div className="flex justify-between gap-3"><dt>Registered holder</dt><dd className="text-right font-semibold">{result.ticket_holder || "Not provided"}</dd></div>
            <div className="flex justify-between gap-3"><dt>Phone</dt><dd className="text-right font-semibold">{result.ticket_holder_phone || "Not provided"}</dd></div>
            <div className="flex justify-between gap-3"><dt>Expiry</dt><dd className="text-right">{result.expiry ? new Date(result.expiry).toLocaleString() : "—"}</dd></div>
          </dl>
        </div>
      ) : null}
      {denied ? (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-5 text-red-950" role="alert" aria-live="assertive">
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-4 border-red-600 text-4xl font-black text-red-700" aria-hidden="true">×</span>
            <div><p className="text-sm font-bold uppercase tracking-wider">Admission not approved</p><p className="mt-1 text-lg font-bold">{result.result.replaceAll("_", " ")}</p></div>
          </div>
          {result.ticket_number ? <p className="mt-4 font-mono text-sm font-bold">{result.ticket_number}</p> : null}
          {result.project_name ? <p className="mt-1 text-sm">{result.project_name}</p> : null}
          {result.organiser_name ? <p className="mt-1 text-sm">Organiser: <strong>{result.organiser_name}</strong></p> : null}
          {result.ticket_holder ? <p className="mt-2 text-sm">Registered holder: <strong>{result.ticket_holder}</strong></p> : null}
          {result.used_at ? <p className="mt-1 text-sm">Previously used: {new Date(result.used_at).toLocaleString()}</p> : null}
          {result.expiry ? <p className="mt-1 text-sm">Expiry: {new Date(result.expiry).toLocaleString()}</p> : null}
          {result.result === "already_used" ? <p className="mt-2 text-xs font-semibold">This ticket has already been accepted. Do not admit again.</p> : null}
          {result.result === "project_paused" ? <p className="mt-2 text-xs font-semibold">This ticket batch is paused by CITYMarket. Contact the organiser.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
