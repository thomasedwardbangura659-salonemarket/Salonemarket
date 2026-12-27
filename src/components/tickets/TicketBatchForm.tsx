"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import TicketIllustration from "@/components/tickets/TicketIllustration";
import { createTicketQrSvg } from "@/lib/tickets/qr";

type TicketType = "event" | "transport";
type CreatedTicket = { ticket_number: string; qr_token: string };
type BatchResult = {
  project_id: string;
  project_name: string;
  quantity: number;
  tickets: CreatedTicket[];
};

const inputClass = "min-h-12 w-full rounded-xl border border-border bg-white px-3 text-sm outline-none focus:border-primary";
const labelClass = "mb-1.5 block text-sm font-semibold text-foreground";

export default function TicketBatchForm() {
  const [type, setType] = useState<TicketType>("event");
  const [name, setName] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [reverseDesign, setReverseDesign] = useState("standard");
  const [reverseNote, setReverseNote] = useState("");
  const [quantity, setQuantity] = useState("4");
  const [flyerFile, setFlyerFile] = useState<File | null>(null);
  const [expiresAt, setExpiresAt] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("");
  const [venue, setVenue] = useState("");
  const [serviceName, setServiceName] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [departure, setDeparture] = useState("");
  const [background, setBackground] = useState("#ffffff");
  const [design, setDesign] = useState("vip-classic");
  const [backDesign, setBackDesign] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  const requestedTickets = Number(quantity);
  const ticketsPerSheet = type === "event" ? 4 : 8;
  const sheetCount = Number.isInteger(requestedTickets) && requestedTickets > 0 ? Math.ceil(requestedTickets / ticketsPerSheet) : 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || result) return;
    setError(null);
    const expiry = new Date(expiresAt);
    if (!expiresAt || Number.isNaN(expiry.getTime()) || expiry <= new Date()) {
      setError("Choose an expiry date and time in the future.");
      return;
    }
    const count = Number(quantity);
    if (!Number.isInteger(count) || count < 1 || count > 2000) {
      setError("Enter a quantity between 1 and 2,000.");
      return;
    }
    const details = {
      ...(type === "event"
        ? { event_date: eventDate || null, event_time: eventTime || null, venue: venue.trim() || null }
        : { service_name: serviceName.trim() || null, vehicle_number: vehicleNumber.trim() || null, origin: origin.trim() || null, destination: destination.trim() || null, departure: departure || null }),
      subtitle: subtitle.trim() || null,
      reverse_design: type === "event" && backDesign ? reverseDesign : null,
      reverse_note: type === "event" && backDesign ? reverseNote.trim() || null : null,
    };
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Ticket creation is temporarily unavailable. Please try again later.");
      return;
    }
    setPending(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("create_ticket_batch", {
        p_project_type: type,
        p_project_name: name.trim(),
        p_details: details,
        p_quantity: count,
        p_expires_at: expiry.toISOString(),
        p_design_key: type === "event" ? design : "transport-basic",
        p_background_color: background,
        p_has_back_design: type === "event" && backDesign,
      });
      if (rpcError) {
        setError(
          rpcError.message.includes("already have an active ticket batch")
            ? "You already have an active or paused batch with this name. Choose a different name or finish the existing batch."
            : rpcError.message || "The ticket batch could not be created."
        );
        return;
      }
      const parsed = data as BatchResult;
      if (!parsed?.project_id || !Array.isArray(parsed.tickets) || parsed.tickets.length !== count) {
        setError("The server returned an incomplete ticket batch. Please contact CTMarket support before retrying.");
        return;
      }
      if (flyerFile && type === "event") {
        try {
          const { data: authData, error: authError } = await supabase.auth.getUser();
          if (authError || !authData.user) throw new Error("Sign in again before uploading the flyer.");
          const extension = flyerFile.type === "image/jpeg" ? "jpg" : flyerFile.type === "image/png" ? "png" : "webp";
          const objectPath = `${authData.user.id}/${parsed.project_id}/front.${extension}`;
          const { error: uploadError } = await supabase.storage.from("citymarket-ticket-artwork").upload(objectPath, flyerFile, { upsert: true, contentType: flyerFile.type, cacheControl: "3600" });
          if (uploadError) throw uploadError;
          const { error: artworkError } = await supabase.rpc("set_ticket_artwork", { p_project_id: parsed.project_id, p_object_path: objectPath });
          if (artworkError) throw artworkError;
        } catch {
          setError("Tickets were created, but the flyer could not be attached. You can add it from the batch details.");
        }
      }
      setResult(parsed);
    } catch {
      setError("We could not reach CTMarket. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (result) {
    return (
      <section className="space-y-5 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="text-center">
          <p className="text-3xl" aria-hidden="true">✓</p>
          <h2 className="mt-2 text-xl font-bold text-foreground">Ticket batch created</h2>
          <p className="mt-1 text-sm text-muted">{result.project_name} · {result.quantity} unique tickets</p>\n          <p className="mt-1 text-sm font-semibold text-foreground">Your PDF contains {Math.ceil(result.quantity / (type === "event" ? 4 : 8))} A4 {Math.ceil(result.quantity / (type === "event" ? 4 : 8)) === 1 ? "sheet" : "sheets"} ({type === "event" ? "4" : "8"} tickets per sheet).</p>
          <p className="mt-2 text-xs text-muted">Every ticket has its own QR code printed on the ticket. Scan the code to open its private registration page. No separate link is printed.</p>
        </div>
        <div className="max-h-[28rem] space-y-2 overflow-y-auto">
          {result.tickets.map((ticket) => (
            <div key={ticket.ticket_number} className="flex items-center justify-between gap-4 rounded-xl border border-border p-3">
              <div className="min-w-0">
                <p className="font-mono text-sm font-black">{ticket.ticket_number}</p>
                <p className="mt-1 text-xs text-muted">Unique admission QR code</p>
              </div>
              <div className="shrink-0 rounded-lg bg-white p-2" aria-label={`QR code for ${ticket.ticket_number}`} dangerouslySetInnerHTML={{ __html: createTicketQrSvg(`https://ctmarket.vercel.app/tickets/register/${ticket.qr_token}`) }} />
            </div>
          ))}
        </div>
        <Link href={`/tickets/print/${result.project_id}`} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-bold text-foreground hover:bg-primary-hover">Download PDF / Print tickets</Link>
        <Link href="/tickets/dashboard" className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-bold text-foreground hover:bg-primary-hover">Go to my ticket dashboard</Link>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-2xl border border-border bg-white p-5 shadow-sm sm:p-7">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-primary-text">New ticket batch</p>
        <h2 className="mt-1 text-xl font-bold">What are you creating?</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setType("event")} aria-pressed={type === "event"} className={`min-h-12 rounded-xl border px-3 text-sm font-semibold ${type === "event" ? "border-primary bg-orange-50 text-foreground" : "border-border bg-white text-muted"}`}>Event tickets</button>
          <button type="button" onClick={() => setType("transport")} aria-pressed={type === "transport"} className={`min-h-12 rounded-xl border px-3 text-sm font-semibold ${type === "transport" ? "border-primary bg-orange-50 text-foreground" : "border-border bg-white text-muted"}`}>Transport tickets</button>
        </div>
      </div>

      <div>
        <label className={labelClass} htmlFor="ticket-project-name">{type === "event" ? "Event name" : "Transport service name"}</label>
        <input id="ticket-project-name" className={inputClass} required minLength={2} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} placeholder={type === "event" ? "e.g. Freetown Music Festival" : "e.g. Freetown to Bo Express"} />
      </div>

      <div><label className={labelClass} htmlFor="ticket-subtitle">Short subtitle / slogan (optional)</label><input id="ticket-subtitle" className={inputClass} maxLength={100} value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="e.g. One unforgettable night" /></div>

      {type === "event" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className={labelClass} htmlFor="ticket-event-date">Event date</label><input id="ticket-event-date" type="date" required className={inputClass} value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></div>
          <div><label className={labelClass} htmlFor="ticket-event-time">Event time</label><input id="ticket-event-time" type="time" required className={inputClass} value={eventTime} onChange={(e) => setEventTime(e.target.value)} /></div>
          <div className="sm:col-span-2"><label className={labelClass} htmlFor="ticket-venue">Venue</label><input id="ticket-venue" required className={inputClass} maxLength={180} value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Venue and location" /></div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className={labelClass} htmlFor="ticket-service-name">Bus / service name</label><input id="ticket-service-name" required className={inputClass} maxLength={120} value={serviceName} onChange={(e) => setServiceName(e.target.value)} /></div>
          <div><label className={labelClass} htmlFor="ticket-vehicle-number">Vehicle number</label><input id="ticket-vehicle-number" required className={inputClass} maxLength={40} value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} /></div>
          <div><label className={labelClass} htmlFor="ticket-origin">From</label><input id="ticket-origin" className={inputClass} maxLength={120} value={origin} onChange={(e) => setOrigin(e.target.value)} /></div>
          <div><label className={labelClass} htmlFor="ticket-destination">Destination</label><input id="ticket-destination" required className={inputClass} maxLength={120} value={destination} onChange={(e) => setDestination(e.target.value)} /></div>
          <div className="sm:col-span-2"><label className={labelClass} htmlFor="ticket-departure">Departure date and time</label><input id="ticket-departure" type="datetime-local" className={inputClass} value={departure} onChange={(e) => setDeparture(e.target.value)} /></div>
        </div>
      )}

      {type === "event" ? (
        <div className="rounded-xl border border-dashed border-primary/50 bg-orange-50/50 p-4">
          <label className={labelClass} htmlFor="ticket-flyer">Attach your event flyer (optional)</label>
          <input id="ticket-flyer" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm" onChange={(event) => {
            const selected = event.target.files?.[0] ?? null;
            if (selected && (!["image/jpeg", "image/png", "image/webp"].includes(selected.type) || selected.size > 5 * 1024 * 1024)) {
              event.target.value = ""; setFlyerFile(null); setError("Choose a JPG, PNG or WebP flyer no larger than 5 MB."); return;
            }
            setError(null); setFlyerFile(selected);
          }} />
          <p className="mt-2 text-xs text-muted">The flyer is placed in a small picture area on each ticket, not stretched across the ticket. JPG, PNG or WebP up to 5 MB.</p>
          {flyerFile ? <p className="mt-1 text-xs font-semibold text-green-800">Selected: {flyerFile.name}</p> : null}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className={labelClass} htmlFor="ticket-quantity">How many tickets in total?</label><input id="ticket-quantity" type="number" min={1} max={2000} step={1} required className={inputClass} value={quantity} onChange={(e) => setQuantity(e.target.value)} /><p className="mt-2 rounded-lg border border-primary/20 bg-orange-50 p-3 text-sm font-semibold text-foreground" aria-live="polite">{sheetCount > 0 ? `${requestedTickets} tickets will be arranged into ${sheetCount} A4 ${sheetCount === 1 ? "sheet" : "sheets"} (${ticketsPerSheet} ${type === "event" ? "event" : "transport"} tickets per sheet).` : "Enter the total number of tickets to calculate your A4 sheets."}</p></div>
        <div><label className={labelClass} htmlFor="ticket-expiry">Ticket expiry date and time</label><input id="ticket-expiry" type="datetime-local" required className={inputClass} value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {type === "event" ? <div><label className={labelClass} htmlFor="ticket-design">Front design</label><select id="ticket-design" className={inputClass} value={design} onChange={(e) => setDesign(e.target.value)}><option value="vip-classic">1. VIP Classic</option><option value="elegant-gold">2. Elegant Gold</option><option value="modern-orange">3. Modern Orange</option><option value="minimal-black">4. Minimal Black</option><option value="royal-purple">5. Royal Purple</option><option value="red-carpet">6. Red Carpet</option><option value="concert-neon">7. Concert Neon</option><option value="wedding-floral">8. Wedding Floral</option><option value="conference-blue">9. Conference Blue</option><option value="luxury-marble">10. Luxury Marble</option><option value="retro-classic">11. Retro Classic</option><option value="green-premium">12. Green Premium</option></select><p className="mt-1 text-xs text-muted">The selected style is shown in the live artwork preview below and on the printed ticket.</p></div> : <div><label className={labelClass} htmlFor="ticket-background">Ticket background colour</label><div className="flex min-h-12 items-center gap-3 rounded-xl border border-border px-3"><input id="ticket-background" aria-label="Ticket background colour" type="color" value={background} onChange={(e) => setBackground(e.target.value)} className="h-8 w-10 cursor-pointer border-0 bg-transparent" /><span className="text-sm font-mono">{background.toUpperCase()}</span></div></div>}
        {type === "event" ? <div><label className={labelClass} htmlFor="ticket-background-event">Ticket background colour</label><div className="flex min-h-12 items-center gap-3 rounded-xl border border-border px-3"><input id="ticket-background-event" aria-label="Ticket background colour" type="color" value={background} onChange={(e) => setBackground(e.target.value)} className="h-8 w-10 cursor-pointer border-0 bg-transparent" /><span className="text-sm font-mono">{background.toUpperCase()}</span></div><label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={backDesign} onChange={(e) => setBackDesign(e.target.checked)} /> Include optional back design</label>
          {backDesign ? <div className="mt-3 space-y-2">
            <label className={labelClass} htmlFor="ticket-back-design">Back-side layout</label>
            <select id="ticket-back-design" className={inputClass} value={reverseDesign} onChange={(e) => setReverseDesign(e.target.value)}>
              <option value="standard">Classic admission information</option>
              <option value="schedule">Event details and schedule</option>
              <option value="custom">Custom message and ticket rules</option>
            </select>
            <label className={labelClass} htmlFor="ticket-back-note">Message for ticket holders (optional)</label>
            <textarea id="ticket-back-note" className={inputClass} rows={3} maxLength={280} value={reverseNote} onChange={(e) => setReverseNote(e.target.value)} placeholder="Add directions, dress code, contact instructions or other event information." />
            <p className="text-xs text-muted">This message is printed on the reverse sheet. Ticket numbers and QR codes remain unchanged.</p>
          </div> : null}</div> : <p className="self-center text-xs leading-relaxed text-muted">Transport tickets will be prepared for the eight-per-A4 landscape layout.</p>}
      </div>

      <div className="rounded-xl border border-border bg-gray-50 p-3">
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Live ticket artwork preview</p>
        <div className="overflow-hidden rounded-lg border border-border bg-white p-2">
          <TicketIllustration projectType={type} designKey={type === "event" ? design : "transport-basic"} backgroundColor={background} />
          <p className="mt-2 text-sm font-extrabold">{name.trim() || (type === "event" ? "Your event name" : "Your transport service")}</p>
          {subtitle.trim() ? <p className="text-xs font-medium text-muted">{subtitle.trim()}</p> : null}
          <p className="text-xs text-muted">{type === "event" ? [eventDate, eventTime, venue].filter(Boolean).join(" · ") || "Event date · time · venue" : [origin, destination].filter(Boolean).join(" → ") || "Journey route"}</p>
        </div>
      </div>

      <p className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">Ticket creation is free. Check all details and expiry carefully. This creates the ticket records and private registration links. Each ticket receives its own QR code. Downloadable A4 print sheets are available immediately after creation. Camera scanning is supported on compatible browsers.</p>
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      <button type="submit" disabled={pending} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 py-3 text-sm font-bold text-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60">{pending ? "Creating ticket batch…" : "Create unique tickets"}</button>
    </form>
  );
}
