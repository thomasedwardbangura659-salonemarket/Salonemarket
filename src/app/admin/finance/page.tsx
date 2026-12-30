import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import StatCard from "@/components/admin/StatCard";
import { requireFounderAccess } from "@/lib/admin-permissions";

export const metadata: Metadata = {
  title: "Financial Control — CITYMarket Founder",
  description: "Founder-only oversight of CITYMarket simulated financial records.",
};

type Overview = {
  currency?: string;
  is_simulated?: boolean;
  simulated_transaction_volume?: number | string;
  pending_seller_proceeds?: number | string;
  pending_agent_earnings?: number | string;
  citymarket_commissions?: number | string;
  tax_allocations?: number | string;
  disputed_balances?: number | string;
  refund_count?: number | string;
  refund_amount?: number | string;
  settlement_count?: number | string;
  settlement_amount?: number | string;
  ledger_transaction_count?: number | string;
  pending_disputes?: number | string;
};

function money(value: number | string | undefined, currency = "SLE"): string {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat("en-SL", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount)
    : "—";
}

function count(value: number | string | undefined): string {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? new Intl.NumberFormat("en").format(amount) : "—";
}

export default async function FounderFinancialControlPage() {
  const { supabase } = await requireFounderAccess();
  const { data, error } = await supabase.rpc("citymarket_founder_financial_overview");
  const overview = (data && typeof data === "object" ? data : {}) as Overview;
  const currency = overview.currency === "SLE" ? "SLE" : "SLE";

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h2 className="font-semibold text-amber-950">Simulated financial records only</h2>
        <p className="mt-1 text-sm text-amber-900">
          These figures come from CITYMarket’s internal test ledger. They are not bank deposits,
          customer funds, electronic money, escrow or withdrawable balances.
        </p>
      </section>
      {error ? (
        <FormAlert tone="warning">
          Financial overview is not available. Confirm that the Prompt 9 test migration has been applied.
        </FormAlert>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard label="Total simulated transaction volume" value={money(overview.simulated_transaction_volume, currency)} hint="Posted simulated payment entries" />
            <StatCard label="Pending seller proceeds" value={money(overview.pending_seller_proceeds, currency)} hint="Seller pending ledger buckets" />
            <StatCard label="Pending delivery agent earnings" value={money(overview.pending_agent_earnings, currency)} hint="Agent pending ledger buckets" />
            <StatCard label="CITYMarket commissions" value={money(overview.citymarket_commissions, currency)} hint="Recorded platform commission allocations" />
            <StatCard label="Tax accounting allocations" value={money(overview.tax_allocations, currency)} hint="Provisional accounting only; not tax remittance" />
            <StatCard label="Disputed balances" value={money(overview.disputed_balances, currency)} hint="Balances in disputed ledger buckets" />
            <StatCard label="Refunds recorded" value={count(overview.refund_count)} hint={money(overview.refund_amount, currency) + " simulated"} />
            <StatCard label="Settlement entries" value={count(overview.settlement_count)} hint={money(overview.settlement_amount, currency) + " simulated"} />
            <StatCard label="Pending disputes" value={count(overview.pending_disputes)} hint="Cases awaiting an authorised outcome" />
            <StatCard label="Posted ledger transactions" value={count(overview.ledger_transaction_count)} hint="Immutable simulated journal headers" />
          </div>
          <p className="text-xs text-muted">
            All amounts are displayed in Sierra Leonean leones (SLE). The dashboard is read-only and does not change balances.
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-3">
        <Link href="/admin/audit?action=financial" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-gray-50">
          Review financial audit events
        </Link>
        <Link href="/admin/orders" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-gray-50">
          Review orders and disputes
        </Link>
      </div>
    </div>
  );
}
