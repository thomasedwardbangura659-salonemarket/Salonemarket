import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import TicketScanner from "@/components/tickets/TicketScanner";

export const metadata: Metadata = {
  title: "Ticket Scanner — CTMarket",
  description: "Verify tickets issued by your CTMarket account.",
};

export default async function TicketScannerPage() {
  await requireUser("/tickets/scanner");
  return (
    <main className="min-h-[70vh] bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-2xl">
        <Link href="/tickets/dashboard" className="text-sm font-semibold text-primary-text underline">← My ticket dashboard</Link>
        <div className="my-5">
          <p className="text-xs font-bold uppercase tracking-widest text-primary-text">CTMarket Tickets</p>
          <h1 className="mt-1 text-2xl font-bold">Ticket verification</h1>
          <p className="mt-2 text-sm text-muted">Check tickets issued by your account. A ticket can only be admitted once.</p>
        </div>
        <TicketScanner />
        <p className="mt-4 text-xs leading-relaxed text-muted">Camera scanning uses your browser&apos;s QR detector where supported. If your browser does not support it, paste the unique ticket link or QR token. The database checks ownership and prevents duplicate admission.</p>
      </div>
    </main>
  );
}
