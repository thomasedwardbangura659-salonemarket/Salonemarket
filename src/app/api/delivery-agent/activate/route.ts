import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hashActivationCode, hashAgentPassword } from "@/lib/seller-delivery-agents/security";

export const runtime = "nodejs";

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }

  const phoneInput = clean(body.whatsappNumber, 24);
  const phone = phoneInput.replace(/[\s()-]/g, "");
  const code = clean(body.activationCode, 80).toUpperCase();
  const password = typeof body.password === "string" ? body.password : "";
  const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";

  if (!/^\+?[0-9]{7,18}$/.test(phone) || !/^[A-Z0-9_-]{20,80}$/.test(code) ||
      password.length < 12 || password.length > 128 || password !== confirmPassword) {
    return NextResponse.json({ error: "Check the WhatsApp number, activation code and password requirements." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Agent activation is not configured yet." }, { status: 503 });

  try {
    const activationHash = hashActivationCode(code);
    const { data: codeValid, error: checkError } = await admin.rpc("seller_delivery_agent_check_activation", {
      p_whatsapp_phone: phone,
      p_activation_code_hash: activationHash,
    });
    if (checkError) return NextResponse.json({ error: "Activation is temporarily unavailable. Please try again later." }, { status: 503 });
    if (!codeValid) return NextResponse.json({ error: "The details could not be verified, or this activation code has expired or already been used." }, { status: 400 });

    const passwordHash = await hashAgentPassword(password);
    const { data, error } = await admin.rpc("seller_delivery_agent_activate", {
      p_whatsapp_phone: phone,
      p_activation_code_hash: activationHash,
      p_password_hash: passwordHash,
    });
    if (error) return NextResponse.json({ error: "Activation is temporarily unavailable. Please try again later." }, { status: 503 });
    if (!data) return NextResponse.json({ error: "The details could not be verified, or this activation code has expired or already been used." }, { status: 400 });
    return NextResponse.json({ activated: true, message: "Your account is activated. You can now sign in." });
  } catch {
    return NextResponse.json({ error: "Activation is temporarily unavailable." }, { status: 503 });
  }
}
