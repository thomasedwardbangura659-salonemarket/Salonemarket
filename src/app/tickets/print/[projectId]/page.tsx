import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createTicketQrSvg } from "@/lib/tickets/qr";
import PrintTicketButton from "@/components/tickets/PrintTicketButton";
import TicketIllustration from "@/components/tickets/TicketIllustration";

export const metadata: Metadata = {
  title: "Print Tickets — CTMarket",
  robots: { index: false, follow: false },
};

type Project = {
  id: string; owner_id: string; project_type: "event" | "transport";
  project_name: string; details: Record<string, unknown>; design_key: string;
  background_color: string; has_back_design: boolean; requested_quantity: number;
  expires_at: string; status: "active" | "paused" | "cancelled";
};
type Ticket = { id: string; ticket_number: string; qr_token: string; status: string };

const SITE_URL = "https://ctmarket.vercel.app";

function pagesOf<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let index = 0; index < items.length; index += size) pages.push(items.slice(index, index + size));
  return pages;
}

function formatValue(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  return value.trim();
}

function TicketCard({ project, ticket, artworkUrl }: { project: Project; ticket: Ticket; artworkUrl?: string | null }) {
  const details = project.details ?? {};
  const qrUrl = `${SITE_URL}/tickets/register/${ticket.qr_token}`;
  const qrSvg = createTicketQrSvg(qrUrl);
  const event = project.project_type === "event";
  const background = /^#[0-9a-f]{6}$/i.test(project.background_color) ? project.background_color : "#ffffff";
  const date = formatValue(details.event_date);
  const time = formatValue(details.event_time);
  const venue = formatValue(details.venue);
  const service = formatValue(details.service_name);
  const vehicle = formatValue(details.vehicle_number);
  const origin = formatValue(details.origin);
  const destination = formatValue(details.destination);
  const departure = formatValue(details.departure);
  const themes: Record<string, { frame: string; accent: string; badge: string }> = {
    "vip-classic": { frame: "border-double border-amber-600", accent: "text-amber-900 font-serif", badge: "rounded-none bg-amber-100 text-amber-900" },
    "elegant-gold": { frame: "border-amber-500", accent: "text-yellow-800 font-serif tracking-wide", badge: "rounded-full bg-yellow-100 text-yellow-900" },
    "modern-orange": { frame: "border-orange-500", accent: "text-orange-800", badge: "rounded-lg bg-orange-100 text-orange-900" },
    "minimal-black": { frame: "border-gray-900", accent: "text-gray-950 tracking-tight", badge: "rounded-none bg-gray-900 text-white" },
    "royal-purple": { frame: "border-purple-600 border-double", accent: "text-purple-900 font-serif", badge: "rounded-full bg-purple-100 text-purple-900" },
    "red-carpet": { frame: "border-red-700 border-4", accent: "text-red-900 uppercase tracking-wide", badge: "rounded-none bg-red-700 text-white" },
    "concert-neon": { frame: "border-fuchsia-600 border-dashed", accent: "text-fuchsia-800 uppercase", badge: "rounded-lg bg-fuchsia-100 text-fuchsia-900" },
    "wedding-floral": { frame: "border-pink-400 border-double", accent: "text-pink-800 font-serif italic", badge: "rounded-full bg-pink-100 text-pink-900" },
    "conference-blue": { frame: "border-blue-600", accent: "text-blue-900 uppercase tracking-wide", badge: "rounded-sm bg-blue-100 text-blue-900" },
    "luxury-marble": { frame: "border-stone-500 border-double", accent: "text-stone-800 font-serif", badge: "rounded-none bg-stone-200 text-stone-900" },
    "retro-classic": { frame: "border-emerald-700 border-dashed", accent: "text-emerald-900 font-serif", badge: "rounded-sm bg-emerald-100 text-emerald-900" },
    "green-premium": { frame: "border-green-700 border-4", accent: "text-green-900 tracking-wide", badge: "rounded-full bg-green-100 text-green-900" },
  };
  const theme = themes[project.design_key] ?? themes["modern-orange"];
  if (event) {
    const dateLabel = date ? new Date(date).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "";
    return (
      <article className="ticket-card event-pass relative grid min-h-0 grid-cols-[30%_1fr] overflow-hidden rounded-xl border border-gray-300 bg-black text-white shadow-sm">
        <section className="ticket-stub relative flex min-w-0 flex-col items-center justify-center gap-2 bg-gradient-to-br from-rose-500 via-red-500 to-orange-500 p-3 text-center text-white">
          <p className="text-xs font-extrabold uppercase tracking-wide"> {formatValue(details.ticket_label) || "ADMIT ONE"} </p>
          <div className="rounded-lg bg-white p-1 shadow-lg">
            <div className="qr-print" aria-label={`QR code for ${ticket.ticket_number}`} dangerouslySetInnerHTML={{ __html: qrSvg }} />
          </div>
          <p className="text-[9px] font-bold uppercase tracking-widest">Scan to register / verify</p>
          <p className="rounded border border-white/60 px-2 py-1 font-mono text-[10px] font-black">{ticket.ticket_number}</p>
          <span className="ticket-notch ticket-notch-top" />
          <span className="ticket-notch ticket-notch-bottom" />
        </section>
        <section className="relative flex min-w-0 flex-col justify-between overflow-hidden p-4 sm:p-6" style={{ backgroundColor: "#090909" }}>
          <div className="pointer-events-none absolute inset-0 opacity-20" style={{ background: `radial-gradient(circle at 85% 20%, ${background} 0, transparent 42%)` }} />
          <div className="relative z-10 flex min-w-0 items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="break-words text-2xl font-black uppercase leading-[0.95] tracking-tight text-white sm:text-4xl">{project.project_name}</h2>
              {formatValue(details.subtitle) ? <p className="mt-2 text-xs font-semibold tracking-wide text-white/75 sm:text-sm">{formatValue(details.subtitle)}</p> : null}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <div className="flex items-center gap-1.5 rounded bg-white/95 px-1.5 py-1 text-gray-900">
                <div className="qr-print h-7 w-7 shrink-0 bg-white" aria-label="CITYMarket website QR code" dangerouslySetInnerHTML={{ __html: createTicketQrSvg(SITE_URL) }} />
                <span className="max-w-16 text-[6px] font-black uppercase leading-tight tracking-wide">CITYMarket<br />Admission</span>
              </div>
              <span className={`border border-white/30 px-2 py-1 text-[8px] font-black uppercase tracking-widest ${theme.badge}`}>{project.design_key.replaceAll("-", " ")}</span>
              {artworkUrl ? <div className="relative h-20 w-20 overflow-hidden rounded-md border-2 border-white/80 bg-white shadow-lg sm:h-24 sm:w-24"><Image src={artworkUrl} alt={`${project.project_name} flyer`} fill unoptimized sizes="120px" className="object-cover" /></div> : null}
            </div>
          </div>
          <div className="relative z-10 mt-4 flex flex-wrap items-end justify-between gap-3">
            <div className="grid grid-cols-3 gap-x-5 gap-y-2 text-[10px] sm:text-xs">
              <div><p className="font-bold uppercase tracking-widest text-white/50">Date</p><p className="mt-1 font-extrabold text-white">{dateLabel || "As announced"}</p></div>
              <div><p className="font-bold uppercase tracking-widest text-white/50">Time</p><p className="mt-1 font-extrabold text-white">{time || "As announced"}</p></div>
              <div className="col-span-1"><p className="font-bold uppercase tracking-widest text-white/50">Venue</p><p className="mt-1 font-extrabold text-white">{venue || "See organiser"}</p></div>
            </div>
            <div className="text-right text-[8px] font-bold uppercase tracking-[0.16em] text-white/60">
              <p>One-time admission</p>
              <p className="mt-1">Valid until {new Date(project.expires_at).toLocaleDateString()}</p>
            </div>
          </div>
        </section>
      </article>
    );
  }
  return (
    <article className={`ticket-card relative flex min-h-0 flex-col overflow-hidden rounded-xl border-[3px] p-3 ${theme.frame}`} style={{ backgroundColor: background }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className={`break-words text-base font-black leading-tight ${theme.accent}`}>{project.project_name}</h2>
              {formatValue(details.subtitle) ? <p className="mt-1 text-[9px] font-semibold opacity-80">{formatValue(details.subtitle)}</p> : null}
              {!event && service && service !== project.project_name ? <p className="mt-1 text-[9px] font-semibold">{service}</p> : null}
            </div>
            <div className="qr-print h-8 w-8 shrink-0 rounded bg-white p-0.5" aria-label="CITYMarket website QR code" dangerouslySetInnerHTML={{ __html: createTicketQrSvg(SITE_URL) }} />
          </div>
        </div>
        <span className={`shrink-0 border border-current px-2 py-1 text-[8px] font-bold uppercase ${theme.badge}`}>{event ? project.design_key.replaceAll("-", " ") : "Travel pass"}</span>
      </div>
      {artworkUrl ? <div className={`relative my-2 w-full overflow-hidden rounded-md ${event ? "h-16" : "h-10"}`}><Image src={artworkUrl} alt={`${project.project_name} ticket artwork`} fill unoptimized sizes="900px" className="object-cover" /></div> : <div className={`my-2 w-full overflow-hidden rounded-md ${event ? "h-16" : "h-10"}`}><TicketIllustration projectType={project.project_type} designKey={project.design_key} backgroundColor={background} /></div>}
      <div className="my-2 border-t border-current/30" />
      <div className="flex min-h-0 flex-1 items-center gap-2">
        <div className="min-w-0 flex-1 space-y-1 text-[9px] leading-snug">
          {event ? (
            <>
              {date ? <p><strong>Date:</strong> {date}</p> : null}
              {time ? <p><strong>Time:</strong> {time}</p> : null}
              {venue ? <p><strong>Venue:</strong> {venue}</p> : null}
              <p><strong>Ticket:</strong> {ticket.ticket_number}</p>
            </>
          ) : (
            <>
              {vehicle ? <p><strong>Vehicle:</strong> {vehicle}</p> : null}
              {origin || destination ? <p><strong>Route:</strong> {origin || "—"} → {destination || "—"}</p> : null}
              {departure ? <p><strong>Departure:</strong> {new Date(departure).toLocaleString()}</p> : null}
              <p><strong>Ticket:</strong> {ticket.ticket_number}</p>
            </>
          )}
          <p><strong>Expires:</strong> {new Date(project.expires_at).toLocaleString()}</p>
          <p className="pt-1 text-[8px] font-semibold uppercase tracking-wide">{ticket.status === "issued" ? "Present this ticket at entry" : `Ticket status: ${ticket.status}`}</p>
        </div>
        <div className="qr-print shrink-0 rounded bg-white p-1" aria-label={`QR code for ${ticket.ticket_number}`} dangerouslySetInnerHTML={{ __html: qrSvg }} />
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-current/30 pt-1 text-[7px] font-semibold uppercase tracking-wide">
        <span>Unique ticket · One-time admission</span>
      </div>
    </article>
  );
}

 
function TicketBackCard({ project, ticket }: { project: Project; ticket: Ticket }) {
  const details = project.details ?? {};
  const qrUrl = `${SITE_URL}/tickets/register/${ticket.qr_token}`;
  const qrSvg = createTicketQrSvg(qrUrl);
  const layout = formatValue(details.reverse_design) || "standard";
  const note = formatValue(details.reverse_note);
  const eventDate = formatValue(details.event_date);
  const eventTime = formatValue(details.event_time);
  const venue = formatValue(details.venue);
  const isSchedule = layout === "schedule";
  const isCustom = layout === "custom";
  return (
    <article className={`ticket-card flex min-h-0 flex-col justify-between overflow-hidden rounded-xl border-2 p-3 text-gray-900 ${isSchedule ? "border-blue-500 bg-blue-50" : isCustom ? "border-orange-400 bg-orange-50" : "border-dashed border-gray-400 bg-white"}`}>
      <div>
        <p className="text-[8px] font-bold uppercase tracking-[0.2em] text-gray-500">CITYMarket · {isSchedule ? "Event details" : isCustom ? "Organiser's message" : "Ticket information"}</p>
        <h2 className="mt-2 text-sm font-black">{project.project_name}</h2>
        {formatValue(details.subtitle) ? <p className="mt-1 text-[9px] font-semibold text-gray-600">{formatValue(details.subtitle)}</p> : null}
        {isSchedule ? (
          <div className="mt-3 space-y-1 rounded-lg border border-blue-200 bg-white/80 p-2 text-[9px]">
            {eventDate ? <p><strong>Date:</strong> {eventDate}</p> : null}
            {eventTime ? <p><strong>Time:</strong> {eventTime}</p> : null}
            {venue ? <p><strong>Venue:</strong> {venue}</p> : null}
          </div>
        ) : null}
        <p className="mt-3 text-[9px] leading-relaxed">{isCustom ? "Please read the organiser's instructions below before attending." : "This ticket is valid for one registered attendee only. Present the QR code to the event organiser for verification. A ticket can be admitted once and cannot be reused after acceptance."}</p>
        {note ? <div className="mt-2 whitespace-pre-wrap rounded-lg border border-current/15 bg-white/80 p-2 text-[9px] leading-relaxed">{note}</div> : null}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="min-w-0 text-[9px]">
          <p><strong>Ticket number:</strong></p>
          <p className="break-all font-mono font-bold">{ticket.ticket_number}</p>
          <p className="mt-2"><strong>Expiry:</strong> {new Date(project.expires_at).toLocaleString()}</p>
          <p className="mt-2 text-[7px] text-gray-500">Keep this ticket safe. Registration details cannot be changed after submission.</p>
        </div>
        <div className="qr-print shrink-0 rounded bg-white p-1" dangerouslySetInnerHTML={{ __html: qrSvg }} />
      </div>
    </article>
  );
}

export default async function PrintTicketBatchPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { supabase, user } = await requireUser("/tickets/dashboard");
  const { projectId } = await params;
  let project: Project | null = null;
  let tickets: Ticket[] = [];

  const founder = await supabase.rpc("is_founder");
  if (!founder.error && founder.data === true) {
    const result = await supabase.rpc("admin_get_ticket_batch_print_data", { p_project_id: projectId });
    if (!result.error && result.data?.project) {
      project = result.data.project as Project;
      tickets = (result.data.tickets ?? []) as Ticket[];
    }
  }

  if (!project) {
    const { data: ownProject } = await supabase.from("ticket_projects")
      .select("id,owner_id,project_type,project_name,details,design_key,background_color,has_back_design,requested_quantity,expires_at,status")
      .eq("id", projectId).eq("owner_id", user.id).maybeSingle();
    if (!ownProject) notFound();
    project = ownProject as Project;
    const { data: ownTickets } = await supabase.from("tickets")
      .select("id,ticket_number,qr_token,status")
      .eq("project_id", projectId).eq("owner_id", user.id)
      .order("ticket_number", { ascending: true });
    tickets = (ownTickets ?? []) as Ticket[];
  }

  if (!tickets.length) notFound();
  let artworkUrl: string | null = null;
  const artworkPath = formatValue(project.details?.artwork_path);
  if (artworkPath) {
    const { data: artwork } = await supabase.storage
      .from("citymarket-ticket-artwork")
      .createSignedUrl(artworkPath, 60 * 60);
    artworkUrl = artwork?.signedUrl ?? null;
  }
  const perSheet = project.project_type === "event" ? 4 : 8;
  const sheets = pagesOf(tickets, perSheet);

  return (
    <main className="print-root min-h-screen bg-gray-100 px-3 py-5 sm:px-6">
      <style>{`
        @page { size: A4 landscape; margin: 8mm; }
        @media print {
          html, body { background: #fff !important; }
          .no-print { display: none !important; }
          .print-root { padding: 0 !important; background: #fff !important; }
          .ticket-sheet { width: 281mm; height: 194mm; margin: 0; padding: 0; gap: 4mm; break-after: page; page-break-after: always; }
          .ticket-sheet:last-child { break-after: auto; page-break-after: auto; }
          .ticket-sheet.event { grid-template-columns: repeat(2, 1fr); grid-template-rows: repeat(2, 1fr); }
          .ticket-sheet.transport { grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(2, 1fr); }
          .ticket-card { border-radius: 2mm !important; padding: 3mm !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .ticket-sheet.event .ticket-card { min-height: 0; height: 93mm; }\n           .ticket-sheet.event .ticket-stub > .qr-print svg { width: 23mm !important; height: 23mm !important; }
          .ticket-sheet.event .qr-print svg { width: 10mm !important; height: 10mm !important; }
          .ticket-sheet.event .ticket-stub > .rounded-lg .qr-print svg { width: 23mm !important; height: 23mm !important; }\n          .ticket-sheet.event .ticket-stub { border-right: 2px dashed rgba(255,255,255,.85); }
          .ticket-sheet.event .ticket-stub .rounded-lg svg { width: 23mm !important; height: 23mm !important; }
          .ticket-sheet.event .relative.z-10 > .shrink-0 .qr-print svg { width: 9mm !important; height: 9mm !important; }\n          .ticket-sheet.event .ticket-notch { position: absolute; right: -4mm; width: 8mm; height: 8mm; border-radius: 50%; background: #fff; }\n          .ticket-sheet.event .ticket-notch-top { top: -4mm; }\n          .ticket-sheet.event .ticket-notch-bottom { bottom: -4mm; }
          .ticket-sheet.transport .ticket-card { padding: 2mm !important; }
           .qr-print svg { width: 19mm !important; height: 19mm !important; }
          .ticket-sheet.transport .flex.items-start.justify-between > .qr-print svg { width: 8mm !important; height: 8mm !important; }
          .ticket-sheet.transport .qr-print svg { width: 19mm !important; height: 19mm !important; }
        }
      `}</style>
      <div className="no-print mx-auto mb-5 flex max-w-5xl flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-4 shadow-sm">
        <div><h1 className="text-lg font-bold">Download ticket PDF</h1><p className="mt-1 text-xs text-muted">{project.project_name} · {tickets.length} unique tickets · {perSheet} per A4 landscape sheet</p><p className="mt-1 text-xs text-muted">Each ticket includes its own admission QR code and a small CITYMarket website QR code.</p></div>
        <div className="flex gap-2"><PrintTicketButton /><Link href="/tickets/dashboard" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 py-2 text-sm font-semibold">Back</Link></div>
      </div>
      {project.status !== "active" ? <p className="no-print mx-auto mb-4 max-w-5xl rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">This batch is {project.status}. Printed tickets will not be accepted while it is paused or cancelled.</p> : null}
      <div className="space-y-6 print:space-y-0">
        {sheets.map((sheet, index) => (
          <div key={index} className="contents">
            <section className={`ticket-sheet mx-auto grid max-w-5xl gap-3 rounded-lg bg-white p-3 shadow-sm print:max-w-none print:rounded-none print:shadow-none ${project.project_type === "event" ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"} ${project.project_type}`}>
              {sheet.map(ticket => <TicketCard key={ticket.id} project={project!} ticket={ticket} artworkUrl={artworkUrl} />)}
            </section>
            {project.project_type === "event" && project.has_back_design ? (
              <section className="ticket-sheet mx-auto grid max-w-5xl grid-cols-1 gap-3 rounded-lg bg-white p-3 shadow-sm print:max-w-none print:rounded-none print:shadow-none sm:grid-cols-2 event">
                {sheet.map(ticket => <TicketBackCard key={ticket.id} project={project!} ticket={ticket} />)}
              </section>
            ) : null}
          </div>
        ))}
      </div>
    </main>
  );
}
