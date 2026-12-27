import type { Metadata } from "next";
import TicketRegistrationForm from "@/components/tickets/TicketRegistrationForm";

export const metadata: Metadata = {
  title: "Register Ticket — CTMarket",
  robots: { index: false, follow: false },
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function TicketRegistrationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const validToken = UUID_PATTERN.test(token);

  return (
    <main className="min-h-[70vh] bg-gray-50 px-4 py-10">
      <section className="mx-auto max-w-lg rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-bold uppercase tracking-widest text-primary-text">CTMarket Tickets</p>
        <h1 className="mt-2 text-2xl font-bold">Welcome! Register your ticket</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Enter the name and phone number of the person who will use this ticket.
        </p>
        <div className="my-5 rounded-xl border border-border bg-gray-50 p-4">
          <p className="text-xs text-muted">Ticket reference</p>
          <p className="mt-1 break-all font-mono text-sm font-semibold">{validToken ? token : "Invalid ticket link"}</p>
        </div>
        {validToken ? (
          <TicketRegistrationForm token={token} />
        ) : (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            This ticket link is not valid. Please contact the organiser or transport operator.
          </p>
        )}
      </section>
    </main>
  );
}
