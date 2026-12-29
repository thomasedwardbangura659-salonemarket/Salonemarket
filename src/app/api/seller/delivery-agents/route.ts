import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { encryptNin, generateActivationCode, hashActivationCode } from "@/lib/seller-delivery-agents/security";

export const runtime = "nodejs";

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validPhone(value: string): boolean {
  return /^\+?[0-9\s()-]{7,24}$/.test(value);
}

export async function GET() {
  const { user } = await requireUser("/account/seller/delivery-agents");
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery management is not configured yet." }, { status: 503 });
  const { data, error } = await admin.from("seller_delivery_agents")
    .select("id,full_name,whatsapp_phone,residential_address,date_of_birth,status,created_at,activated_at")
    .eq("seller_user_id", user.id).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "Could not load delivery agents." }, { status: 503 });
  return NextResponse.json({ agents: data ?? [] }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: Request) {
  const { user, supabase } = await requireUser("/account/seller/delivery-agents");
  if (!supabase) return NextResponse.json({ error: "Account service unavailable." }, { status: 503 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery management is not configured yet." }, { status: 503 });

  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }

  const fullName = clean(body.fullName, 120);
  const phoneInput = clean(body.whatsappNumber, 24);
  const phone = phoneInput.replace(/[\s()-]/g, "");
  const address = clean(body.address, 240);
  const dob = clean(body.dateOfBirth, 10);
  const nin = clean(body.nin, 40).replace(/\s/g, "").toUpperCase();
  if (fullName.length < 2 || !validPhone(phoneInput) || address.length < 3 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)) ||
      new Date(dob).toISOString().slice(0, 10) !== dob || new Date(dob) > (() => { const cutoff = new Date(); cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 18); return cutoff; })() ||
      nin.length < 5 || nin.length > 40) {
    return NextResponse.json({ error: "Please check all fields and enter a valid date of birth and NIN." }, { status: 400 });
  }
  if (await supabase.from("seller_profiles").select("user_id").eq("user_id", user.id).maybeSingle().then(r => !r.data || !!r.error)) {
    return NextResponse.json({ error: "Complete your seller profile before registering delivery agents." }, { status: 403 });
  }

  let ninCiphertext: Buffer;
  try { ninCiphertext = encryptNin(nin); }
  catch { return NextResponse.json({ error: "Secure NIN storage is not configured. No agent was registered." }, { status: 503 }); }

  const activationCode = generateActivationCode();
  const activationHash = hashActivationCode(activationCode);
  const { data: agentId, error } = await admin.rpc("seller_delivery_agent_create", {
    p_seller_user_id: user.id,
    p_full_name: fullName,
    p_whatsapp_phone: phone,
    p_residential_address: address,
    p_date_of_birth: dob,
    p_nin_ciphertext: `\\x${ninCiphertext.toString("hex")}`,
    p_activation_code_hash: activationHash,
    p_activation_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  if (error || !agentId) return NextResponse.json({ error: "The delivery agent could not be registered. Please check the number and try again." }, { status: 400 });

  return NextResponse.json({
    agent: { id: agentId, full_name: fullName, whatsapp_phone: phone, status: "pending_activation" },
    activationCode,
    activationExpiresInHours: 24,
  }, { status: 201 });
}


export async function PATCH(request: Request) {
  const { user } = await requireUser("/account/seller/delivery-agents");
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery management is not configured yet." }, { status: 503 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const agentId = clean(body.agentId, 64);
  const status = clean(body.status, 24);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(agentId) ||
      !["active", "suspended", "deactivated"].includes(status)) {
    return NextResponse.json({ error: "Invalid agent or status." }, { status: 400 });
  }
  const update: Record<string, string | null> = { status };
  if (status === "suspended") update.suspended_at = new Date().toISOString();
  if (status === "deactivated") update.deactivated_at = new Date().toISOString();
  if (status === "active") { update.suspended_at = null; update.deactivated_at = null; }
  const { data, error } = await admin.from("seller_delivery_agents")
    .update(update).eq("id", agentId).eq("seller_user_id", user.id)
    .in("status", status === "active" ? ["suspended"] : status === "suspended" ? ["active"] : ["pending_activation", "active", "suspended"])
    .select("id,status").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "The agent could not be updated. Check that the agent belongs to your store and is not deactivated." }, { status: 404 });
  return NextResponse.json({ agent: data });
}
