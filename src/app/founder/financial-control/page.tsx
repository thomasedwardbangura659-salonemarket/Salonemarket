import type { Metadata } from "next";
import Link from "next/link";
import { requireFounderPortal } from "@/lib/founder";
import { setFounderDeliveryAgentStatus } from "./actions";

export const metadata: Metadata = {
  title: "Financial control — CITYMarket Founder",
  description: "Founder-only simulated financial oversight and delivery agent administration.",
  robots: { index: false, follow: false },
};

type Agent = {
  agent_id: string;
  seller_user_id: string;
  seller_name: string;
  full_name: string;
  whatsapp_phone: string;
  status: "pending_activation" | "active" | "suspended" | "deactivated";
  created_at: string;
};
type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}
function nested(value: unknown, key: string): JsonObject {
  return object(object(value)[key]);
}
function amount(value: unknown): string {
  const number = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(number) ? `SLE ${number.toLocaleString("en-SL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—";
}
function count(value: unknown): string {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number.toLocaleString("en-US") : "—";
}
function date(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
    <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
    <p className="mt-2 text-xl font-bold tabular-nums text-white">{value}</p>
    {note ? <p className="mt-1 text-xs text-slate-400">{note}</p> : null}
  </div>;
}

export default async function FounderFinancialControlPage({
  searchParams,
}: {
  searchParams: Promise<{ updated?: string }>;
}) {
  const { supabase } = await requireFounderPortal();
  const params = await searchParams;
  const [summaryResult, agentsResult] = await Promise.all([
    supabase.rpc("citymarket_founder_financial_overview"),
    supabase.rpc("citymarket_founder_list_delivery_agents"),
  ]);
  const summary = object(summaryResult.data);
  const finance = nested(summary, "finance");
  const allocations = nested(summary, "delivery_allocations");
  const accounts = nested(summary, "accounts");
  const orders = nested(summary, "orders");
  const disputes = nested(summary, "disputes");
  const agents = (Array.isArray(agentsResult.data) ? agentsResult.data : []) as Agent[];

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <Link href="/founder" className="text-sm font-semibold text-orange-400 hover:text-orange-300">← Founder control centre</Link>
        <h1 className="mt-2 text-2xl font-bold text-white">Financial & delivery control</h1>
        <p className="mt-1 text-sm text-slate-400">Founder-only oversight. All amounts below are simulated SLE ledger records, not real customer funds.</p>
      </div>
      <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">SIMULATED ONLY</span>
    </div>
    {params.updated === "1" ? <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">Delivery agent status updated and recorded in the audit log.</p> : null}
    {summaryResult.error || agentsResult.error ? <p role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">Some Prompt 9 data is unavailable. Confirm the Prompt 9 development migration is applied to the test environment. No production migration has been applied.</p> : null}

    <section className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-300">Marketplace oversight</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Buyer accounts" value={count(accounts.buyers)} />
        <Metric label="Seller accounts" value={count(accounts.sellers)} />
        <Metric label="Delivery agents" value={count(accounts.delivery_agents)} note={`${count(accounts.active_agents)} active · ${count(accounts.suspended_agents)} suspended`} />
        <Metric label="Orders" value={count(orders.total)} note={`${count(orders.delivered)} delivered · ${count(orders.disputed)} disputed`} />
      </div>
    </section>

    <section className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-300">Simulated financial monitoring</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Metric label="Simulated transaction volume" value={amount(finance.simulated_transaction_volume)} />
        <Metric label="Pending seller proceeds" value={amount(finance.pending_seller_proceeds)} />
        <Metric label="Pending agent earnings" value={amount(finance.pending_agent_earnings)} />
        <Metric label="CITYMarket commissions" value={amount(finance.platform_commissions)} />
        <Metric label="Provisional tax allocations" value={amount(finance.provisional_tax_allocations)} note="Accounting allocation only; not confirmed tax collected." />
        <Metric label="Disputed balances" value={amount(finance.disputed_balances)} />
        <Metric label="Simulated refunds" value={amount(finance.simulated_refund_value)} note={`${count(finance.refund_transactions)} refund records`} />
        <Metric label="Simulated settlements" value={count(finance.simulated_settlement_transactions)} note="Recorded payout transactions; not bank transfers." />
        <Metric label="Payment test intents" value={count(summary.provider_test_records)} note="Sandbox/test records only." />
      </div>
    </section>

    <section className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-300">Delivery fee allocations</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Allocation records" value={count(allocations.orders)} />
        <Metric label="Agent allocation" value={amount(allocations.agent_amount)} />
        <Metric label="CITYMarket allocation" value={amount(allocations.platform_amount)} />
        <Metric label="Provisional tax" value={amount(allocations.provisional_tax_amount)} />
        <Metric label="Unallocated amount" value={amount(allocations.unallocated_amount)} />
        <Metric label="Disputes" value={count(disputes.total)} note={`${count(disputes.open)} open or under review`} />
      </div>
    </section>

    <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
      <div className="border-b border-slate-800 p-4">
        <h2 className="font-semibold text-white">Delivery agent oversight</h2>
        <p className="mt-1 text-xs text-slate-400">Review seller ownership and suspend or reactivate access. Every change requires a reason and is written to the append-only audit log. NIN and private identity documents are not displayed.</p>
      </div>
      {agents.length === 0 ? <p className="p-4 text-sm text-slate-400">No delivery agents are available, or the agent list could not be loaded.</p> : <div className="divide-y divide-slate-800">
        {agents.map((agent) => <div key={agent.agent_id} className="grid gap-3 p-4 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <p className="font-semibold text-white">{agent.full_name}</p>
            <p className="mt-1 text-xs text-slate-400">{agent.seller_name} · {agent.whatsapp_phone}</p>
            <p className="mt-1 text-xs text-slate-500">Agent {agent.agent_id.slice(0, 8)} · Registered {date(agent.created_at)} · Status: {agent.status.replaceAll("_", " ")}</p>
          </div>
          {agent.status === "active" || agent.status === "suspended" ? <form action={setFounderDeliveryAgentStatus} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="agentId" value={agent.agent_id} />
            <input type="hidden" name="status" value={agent.status === "active" ? "suspended" : "active"} />
            <label className="min-w-48 flex-1 text-xs text-slate-400">Reason
              <input name="reason" required minLength={10} maxLength={500} placeholder="Reason for this action" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" />
            </label>
            <button type="submit" className="rounded-lg bg-orange-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-orange-400">{agent.status === "active" ? "Suspend agent" : "Reactivate agent"}</button>
          </form> : <span className="text-xs text-slate-500">Seller-managed activation required</span>}
        </div>)}
      </div>}
    </section>
  </div>;
}
