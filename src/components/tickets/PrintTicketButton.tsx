"use client";

export default function PrintTicketButton() {
  return <button type="button" onClick={() => window.print()} className="min-h-11 rounded-lg bg-primary px-5 py-2 text-sm font-bold text-foreground">Download PDF / Print</button>;
}
