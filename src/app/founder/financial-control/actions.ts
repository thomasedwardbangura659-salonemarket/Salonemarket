"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFounderPortal } from "@/lib/founder";

export async function setFounderDeliveryAgentStatus(formData: FormData) {
  const agentId = String(formData.get("agentId") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(agentId)) {
    throw new Error("Invalid delivery agent reference.");
  }
  if (!["active", "suspended"].includes(status) || reason.length < 10 || reason.length > 500) {
    throw new Error("Choose a valid status and provide a reason of 10–500 characters.");
  }
  const { supabase } = await requireFounderPortal();
  const { error } = await supabase.rpc("citymarket_founder_set_delivery_agent_status", {
    p_agent_id: agentId,
    p_new_status: status,
    p_reason: reason,
  });
  if (error) throw new Error("The founder action could not be completed. Refresh and verify the agent status.");
  revalidatePath("/founder");
  revalidatePath("/founder/financial-control");
  revalidatePath("/admin/audit");
  redirect("/founder/financial-control?updated=1");
}
