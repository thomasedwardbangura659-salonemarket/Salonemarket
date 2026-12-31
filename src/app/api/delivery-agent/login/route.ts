import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hashSessionToken, verifyAgentPassword } from "@/lib/seller-delivery-agents/security";

export const runtime = "nodejs";
const COOKIE = "citymarket_delivery_agent_session";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid sign-in details." }, { status: 400 }); }

  const rawPhone = typeof body.whatsappNumber === "string" ? body.whatsappNumber.trim() : "";
  const phone = rawPhone.replace(/[\s()-]/g, "");
  const password = typeof body.password === "string" ? body.password : "";
  if (!/^\+?[0-9]{7,18}$/.test(phone) || password.length < 1 || password.length > 128) {
    return NextResponse.json({ error: "WhatsApp number or password is incorrect." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Agent sign-in is not configured yet." }, { status: 503 });

  const { data: agent } = await admin.from("seller_delivery_agents")
    .select("id,status").eq("whatsapp_phone", phone).maybeSingle();
  if (!agent) return NextResponse.json({ error: "WhatsApp number or password is incorrect." }, { status: 401 });

  if (agent.status !== "active") {
    return NextResponse.json({ error: "WhatsApp number or password is incorrect." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const { data: credential } = await admin.from("seller_delivery_agent_credentials")
    .select("password_hash,locked_until").eq("agent_id", agent.id).maybeSingle();
  if (!credential?.password_hash) return NextResponse.json({ error: "WhatsApp number or password is incorrect." }, { status: 401 });

  if (credential.locked_until && new Date(credential.locked_until).getTime() > Date.now()) {
    return NextResponse.json({ error: "Sign-in is temporarily locked. Please try again later." }, { status: 429 });
  }

  const valid = await verifyAgentPassword(password, credential.password_hash);
  if (!valid) {
    await admin.rpc("seller_delivery_agent_failed_login", { p_agent_id: agent.id });
    return NextResponse.json({ error: "WhatsApp number or password is incorrect." }, { status: 401 });
  }
  await admin.rpc("seller_delivery_agent_reset_login_failures", { p_agent_id: agent.id });
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await admin.rpc("seller_delivery_agent_create_session", {
    p_agent_id: agent.id, p_token_hash: hashSessionToken(token), p_expires_at: expiresAt,
  });
  if (error) return NextResponse.json({ error: "Could not create a secure session. Please try again." }, { status: 503 });

  const response = NextResponse.json({ signedIn: true }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set(COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", expires: new Date(expiresAt),
  });
  return response;
}
