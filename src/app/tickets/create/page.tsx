import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import TicketBatchForm from "@/components/tickets/TicketBatchForm";

export const metadata: Metadata = {
  title: "Create Unique Ticket — CTMarket",
  description: "Create free event and transport ticket batches on CITYMarket. No founder approval required.",
};

export default async function CreateTicketPage() {
  await requireUser("/tickets/create");
  return (
    <main className="min-h-[70vh] bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <Link href="/tickets/dashboard" className="text-sm font-semibold text-primary-text underline">← My ticket dashboard</Link>
        <div className="my-5">
          <p className="text-xs font-bold uppercase tracking-widest text-primary-text">CITYMarket Tickets</p>
          <h1 className="mt-1 text-2xl font-bold">Create unique tickets</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">All signed-in CITYMarket users can create event and transport ticket batches free of charge. No founder approval is required. You remain responsible for your own batch, ticket details and expiry. Each ticket receives its own unique number and private registration link.</p>
        </div>
        <TicketBatchForm />
      </div>
    </main>
  );
}
