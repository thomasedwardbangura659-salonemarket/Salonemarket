import "server-only";

import { cookies } from "next/headers";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hashSessionToken } from "@/lib/seller-delivery-agents/security";

const COOKIE = "citymarket_delivery_agent_session";

export async function getDeliveryAgentSession() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token || token.length < 32 || token.length > 128) return null;
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { data: session } = await admin.from("seller_delivery_agent_sessions")
    .select("id,agent_id,expires_at,revoked_at")
    .eq("token_hash", hashSessionToken(token)).maybeSingle();
  if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) return null;

  const { data: agent } = await admin.from("seller_delivery_agents")
    .select("id,full_name,whatsapp_phone,status,seller_user_id")
    .eq("id", session.agent_id).maybeSingle();
  if (!agent || agent.status !== "active") return null;

  return { agent, sessionId: session.id };
}
