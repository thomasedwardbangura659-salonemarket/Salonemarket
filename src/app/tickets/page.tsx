import type { Metadata } from "next";
import Link from "next/link";
import { getSessionUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Create Unique Ticket — CTMarket",
  description:
    "Create and manage unique event and transport tickets with individual QR codes on CTMarket.",
};

const services = [
  {
    title: "Event Tickets",
    description:
      "Create VIP, regular, wedding, concert, conference and other event tickets. Choose a front design, optional back design, and print four tickets on each A4 landscape sheet.",
    details: [
      "12 planned front design styles",
      "Optional double-sided ticket design",
      "Unique QR code and ticket number for every ticket",
      "Advance attendee registration",
      "Private organiser scanner and scan history",
    ],
  },
  {
    title: "Transport Tickets",
    description:
      "Create passenger tickets for buses and other transport services. Add the vehicle, route, destination and journey details, then print eight tickets on each A4 landscape sheet.",
    details: [
      "Bus or transport name and vehicle number",
      "Departure, destination, date and time",
      "Custom background colour and optional logo/photo",
      "Unique QR code and passenger registration",
      "Private operator scanner and scan history",
    ],
  },
];

export default async function TicketsPage() {
  const { user } = await getSessionUser();

  return (
    <main className="min-h-[70vh] bg-gray-50">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-foreground/80">
            CTMarket Tickets
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Create Unique Ticket
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-foreground sm:text-lg">
            Create, personalise and print event or transport tickets. Every
            ticket will have its own unique QR code for advance registration
            and secure verification.
          </p>
          <p className="mt-4 inline-flex rounded-full border border-foreground/20 bg-white/70 px-3 py-1.5 text-sm font-semibold text-foreground">
            Free ticket creation
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid gap-5 md:grid-cols-2">
          {services.map((service) => (
            <section
              key={service.title}
              className="rounded-2xl border border-border bg-white p-6 shadow-sm"
            >
              <h2 className="text-xl font-bold text-foreground">
                {service.title}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                {service.description}
              </p>
              <ul className="mt-5 space-y-2">
                {service.details.map((detail) => (
                  <li
                    key={detail}
                    className="flex gap-2 text-sm leading-relaxed text-foreground"
                  >
                    <span aria-hidden="true" className="font-bold text-primary-text">
                      ✓
                    </span>
                    <span>{detail}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <section className="mt-6 rounded-2xl border border-border bg-white p-5 shadow-sm">
          <h2 className="font-bold text-foreground">Start creating your tickets</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Create an event or transport ticket batch, set its expiry and issue unique ticket numbers with private registration links. Each ticket receives a unique QR code. Organisers can download printable A4 PDF sheets and verify tickets using the scanner.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href={user ? "/tickets/create" : "/login?next=%2Ftickets%2Fcreate"}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-foreground px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-foreground/90"
            >
              {user ? "Create unique ticket" : "Sign in to create tickets"}
            </Link>
            {user ? <Link href="/tickets/dashboard" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-white px-5 py-3 text-sm font-semibold text-foreground hover:bg-gray-50">My ticket dashboard</Link> : null}
            <Link
              href="/"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-white px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-gray-50"
            >
              Back to CTMarket
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
