import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import { requireFounderAccess } from "@/lib/admin-permissions";

export const metadata: Metadata = {
  title: "Delivery Agent Oversight — CITYMarket Founder",
  description: "Founder-only oversight of seller-managed delivery agents.",
};

type Agent = {
  agent_id: string;
  seller_user_id: string;
  seller_name: string;
  full_name: string;
  whatsapp_phone: string;
  status: "pending_activation" | "active" | "suspended" | "deactivated";
  created_at: string;
  activated_at: string | null;
  suspended_at: string | null;
  deactivated_at: string | null;
};

async function updateAgentStatus(formData: FormData) {
  "use server";
  const { supabase } = await requireFounderAccess();
  const agentId = String(formData.get("agentId") ?? "");
  const status = String(formData.get("status") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!agentId || (status !== "active" && status !== "suspended") || reason.length < 10) {
    redirect("/admin/delivery-agents?result=invalid");
  }
  const { error } = await supabase.rpc("citymarket_founder_set_delivery_agent_status", {
    p_agent_id: agentId,
    p_status: status,
    p_reason: reason,
  });
  if (error) redirect("/admin/delivery-agents?result=failed");
  redirect("/admin/delivery-agents?result=success");
}

function date(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export default async function FounderDeliveryAgentAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {\n  const params = await searchParams;
  const { supabase } = await requireFounderAccess();
  const { data, error } = await supabase.rpc("citymarket_founder_list_delivery_agents");
  const agents = (Array.isArray(data) ? data : []) as Agent[];

  return (
    <div className="space-y-4">
      {params.result === "success" ? <FormAlert tone="success">Delivery agent status updated and recorded in the audit log.</FormAlert> : null}
      {params.result === "failed" ? <FormAlert tone="error">The status change was rejected. Check the agent status and try again.</FormAlert> : null}
      {params.result === "invalid" ? <FormAlert tone="error">Provide a valid status change and a reason of at least 10 characters.</FormAlert> : null}
      <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h2 className="font-semibold text-amber-950">Founder-only delivery agent oversight</h2>
        <p className="mt-1 text-sm text-amber-900">
          This list excludes national identity numbers, password hashes, activation codes and session tokens.
          Suspending an agent blocks their active status; reactivation is audited.
        </p>
      </section>
      {error ? (
        <FormAlert tone="warning">
          Delivery agent records could not be loaded. Confirm that the Prompt 9 test migration has been applied.
        </FormAlert>
      ) : agents.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">
          No seller-managed delivery agents are currently registered.
        </p>
      ) : (
        <div className="space-y-3">
          {agents.map((agent) => (
            <section key={agent.agent_id} className="rounded-xl border border-border bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold">{agent.full_name}</h2>
                  <p className="text-sm text-muted">{agent.whatsapp_phone}</p>
                  <p className="mt-1 text-sm">Seller: {agent.seller_name}</p>
                  <p className="break-all text-xs text-muted">Seller account: {agent.seller_user_id}</p>
                  <p className="mt-1 text-xs text-muted">Registered: {date(agent.created_at)} · Activated: {date(agent.activated_at)}</p>
                </div>
                <span className="rounded-full border border-border px-3 py-1 text-xs font-semibold">{agent.status.replaceAll("_", " ")}</span>
              </div>
              {agent.status === "active" || agent.status === "pending_activation" ? (
                <form action={updateAgentStatus} className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input type="hidden" name="agentId" value={agent.agent_id} />
                  <input type="hidden" name="status" value="suspended" />
                  <input name="reason" required minLength={10} maxLength={1000} placeholder="Reason for suspension (at least 10 characters)" className="min-h-11 min-w-0 flex-1 rounded-lg border border-border px-3 text-sm" />
                  <button type="submit" className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800">Suspend agent</button>
                </form>
              ) : null}
              {agent.status === "suspended" ? (
                <form action={updateAgentStatus} className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input type="hidden" name="agentId" value={agent.agent_id} />
                  <input type="hidden" name="status" value="active" />
                  <input name="reason" required minLength={10} maxLength={1000} placeholder="Reason for reactivation (at least 10 characters)" className="min-h-11 min-w-0 flex-1 rounded-lg border border-border px-3 text-sm" />
                  <button type="submit" className="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-gray-50">Reactivate agent</button>
                </form>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
