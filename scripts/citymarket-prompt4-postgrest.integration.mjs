import assert from "node:assert/strict";
import { createCipheriv, createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.ANON_KEY;
const pinKeyText = process.env.CITYMARKET_DELIVERY_PIN_KEY;
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:3000";
const noKeyAppUrl = process.env.APP_URL_NO_KEY;
const invalidKeyAppUrl = process.env.APP_URL_INVALID_KEY;
assert.ok(url && serviceKey && anonKey, "Local Supabase URL, anon key and service-role key are required.");
assert.ok(pinKeyText, "A dedicated test-only delivery PIN key is required.");
const pinKey = Buffer.from(pinKeyText, "base64");
assert.equal(pinKey.length, 32, "Delivery PIN key must decode to exactly 32 bytes.");

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const suffix = randomBytes(8).toString("hex");
const createdUsers = [];
const createdAgents = [];
const createdOrders = [];
const createdAgentSessions = [];
const createdPolicyAcceptances = [];
const api = async (path, options = {}) => {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`PostgREST ${path} failed (${response.status}): ${body}`);
  return body ? JSON.parse(body) : null;
};
async function makeUser(label) {
  const email = `prompt4-${label}-${suffix}@example.invalid`;
  const password = `T3st-${randomBytes(18).toString("base64url")}!`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: `Prompt 4 ${label}`, phone: label === "seller" ? "+232760000001" : "+232760000002", ...(label === "seller" ? { district_slug: "western-urban", area: "Freetown" } : {}) },
  });
  if (error) throw error;
  createdUsers.push(data.user.id);
  const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: signedIn, error: signInError } = await publicClient.auth.signInWithPassword({ email, password });
  if (signInError || !signedIn.session) throw signInError ?? new Error("Synthetic user sign-in did not return a session.");
  return { id: data.user.id, email, password, session: signedIn.session };
}
async function makeAgent(sellerId, label) {
  const rows = await api("seller_delivery_agents", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      seller_user_id: sellerId,
      full_name: `Prompt 4 ${label}`,
      whatsapp_phone: `+23276${randomInt(1000000, 9999999)}`,
      residential_address: "Synthetic integration test address",
      date_of_birth: "1990-01-01",
      status: "active",
      activated_at: new Date().toISOString(),
    }),
  });
  createdAgents.push(rows[0].id);
  return rows[0].id;
}
async function makeOrder(buyerId, sellerId, agentId, districtId) {
  const rows = await api("orders", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      buyer_id: buyerId,
      seller_id: sellerId,
      status: "delivered_awaiting_confirmation",
      subtotal: 100,
      delivery_fee: 0,
      total: 100,
      contact_name: "Synthetic Test Buyer",
      contact_phone: "+23276000000",
      delivery_district_id: districtId,
      delivery_address: "Synthetic integration test delivery address",
      idempotency_key: randomBytes(16).toString("hex").replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5"),
      delivery_agent_id: agentId,
    }),
  });
  createdOrders.push(rows[0].id);
  return rows[0].id;
}
async function rpc(name, args) {
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const body = await response.text();
  assert.ok(response.status === 200 || response.status === 204, `${name} HTTP status: ${response.status} ${body}`);
  return body ? JSON.parse(body) : null;
}

try {
  const [seller, buyer, otherBuyer] = await Promise.all([
    makeUser("seller"), makeUser("buyer"), makeUser("other-buyer"),
  ]);
  const [assignedAgent, unrelatedAgent] = await Promise.all([
    makeAgent(seller.id, "assigned agent"), makeAgent(seller.id, "unrelated agent"),
  ]);
  const districts = await api("districts?select=id&limit=1");
  assert.ok(districts?.[0]?.id, "A seeded district is required for the synthetic order.");
  const orderId = await makeOrder(buyer.id, seller.id, assignedAgent, districts[0].id);

  // Exercise the real HTTP PostgREST JSON -> PostgreSQL bytea input path.
  const pin = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", pinKey, iv);
  const encrypted = Buffer.concat([cipher.update(pin, "utf8"), cipher.final()]);
  const ciphertext = Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  const pinHash = createHmac("sha256", pinKey).update(pin, "utf8").digest("hex");
  const byteaJsonValue = "\\x" + ciphertext.toString("hex");
  await rpc("delivery_confirmation_pin_issue", {
    p_agent_id: assignedAgent,
    p_order_id: orderId,
    p_pin_hash: pinHash,
    p_pin_ciphertext: byteaJsonValue,
    p_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });

  const stored = await api(`order_delivery_confirmation_pins?select=pin_ciphertext,expires_at&order_id=eq.${orderId}`);
  assert.equal(stored.length, 1, "PIN row was not stored through PostgREST.");
  const encoded = stored[0].pin_ciphertext;
  assert.equal(typeof encoded, "string", "PostgREST must return bytea as a string.");
  assert.ok(encoded.startsWith("\\x"), `Unexpected bytea output representation: ${JSON.stringify(encoded.slice(0, 12))}`);
  const returnedBytes = Buffer.from(encoded.slice(2), "hex");
  assert.deepEqual(returnedBytes, ciphertext, "PostgREST bytea output did not round-trip the exact ciphertext.");
  const decipher = (await import("node:crypto")).createDecipheriv("aes-256-gcm", pinKey, returnedBytes.subarray(0, 12));
  decipher.setAuthTag(returnedBytes.subarray(12, 28));
  const decryptedPin = Buffer.concat([decipher.update(returnedBytes.subarray(28)), decipher.final()]).toString("utf8");
  assert.equal(decryptedPin, pin, "Encrypted PIN could not be decrypted after PostgREST round-trip.");

  // Wrong agent must not verify; assigned agent succeeds exactly once.
  assert.equal(await rpc("delivery_agent_verify_confirmation_pin", {
    p_agent_id: unrelatedAgent, p_order_id: orderId, p_pin_hash: pinHash,
  }), false, "An unrelated agent verified this delivery.");

  // Give both synthetic buyers the current policy acceptance required by the app route.
  const policyRows = await admin.from("policy_acceptances").insert([
    { user_id: buyer.id, terms_version: "1.0", privacy_version: "1.0", policy_revision: "2026-12-18", acceptance_status: "accepted" },
    { user_id: otherBuyer.id, terms_version: "1.0", privacy_version: "1.0", policy_revision: "2026-12-18", acceptance_status: "accepted" },
  ]).select("id");
  if (policyRows.error) throw policyRows.error;
  createdPolicyAcceptances.push(...policyRows.data.map((row) => row.id));

  async function cookieFor(session) {
    const jar = new Map();
    const ssr = createServerClient(url, anonKey, {
      cookies: {
        getAll: () => [...jar.entries()].map(([name, value]) => ({ name, value })),
        setAll: (updates) => updates.forEach(({ name, value }) => jar.set(name, value)),
      },
    });
    const { error } = await ssr.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (error) throw error;
    return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
  }
  const buyerCookie = await cookieFor(buyer.session);
  const otherBuyerCookie = await cookieFor(otherBuyer.session);

  // Exercise the actual Next.js buyer route, not only the database RLS policy.
  const ownPinResponse = await fetch(`${appUrl}/api/account/orders/${orderId}/delivery-confirmation-pin`, {
    headers: { Cookie: buyerCookie },
  });
  const ownPinBody = await ownPinResponse.json();
  assert.equal(ownPinResponse.status, 200, `Owning buyer PIN route failed: ${JSON.stringify(ownPinBody)}`);
  assert.equal(ownPinBody.pin, pin, "Buyer API returned a PIN that does not match the encrypted PostgREST record.");
  const foreignPinResponse = await fetch(`${appUrl}/api/account/orders/${orderId}/delivery-confirmation-pin`, {
    headers: { Cookie: otherBuyerCookie },
  });
  assert.equal(foreignPinResponse.status, 404, "A different buyer retrieved another buyer's delivery PIN.");

  for (const [label, testUrl] of [["missing", noKeyAppUrl], ["invalid", invalidKeyAppUrl]]) {
    assert.ok(testUrl, "The " + label + "-key test server URL is required.");
    const failClosedResponse = await fetch(testUrl + "/api/account/orders/" + orderId + "/delivery-confirmation-pin", {
      headers: { Cookie: buyerCookie },
    });
    assert.equal(failClosedResponse.status, 503, "The buyer PIN route did not fail closed with a " + label + " encryption key.");
  }

  // Exercise actual agent HTTP session authentication and the assigned-agent route boundary.
  async function makeAgentCookie(agentId) {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
    const { data, error } = await admin.from("seller_delivery_agent_sessions").insert({
      agent_id: agentId,
      token_hash: tokenHash,
      expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    }).select("id").single();
    if (error) throw error;
    createdAgentSessions.push(data.id);
    return `citymarket_delivery_agent_session=${token}`;
  }
  const assignedAgentCookie = await makeAgentCookie(assignedAgent);
  const unrelatedAgentCookie = await makeAgentCookie(unrelatedAgent);
  const endpoint = `${appUrl}/api/account/orders/${orderId}/delivery-confirmation-pin`;
  const deniedAgentResponse = await fetch(endpoint, {
    method: "POST",
    headers: { Cookie: unrelatedAgentCookie, "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
  });
  assert.equal(deniedAgentResponse.status, 400, "An unrelated agent HTTP session verified this order.");
  const verifiedResponse = await fetch(endpoint, {
    method: "POST",
    headers: { Cookie: assignedAgentCookie, "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
  });
  const verifiedBody = await verifiedResponse.json();
  assert.equal(verifiedResponse.status, 200, `Assigned agent HTTP verification failed: ${JSON.stringify(verifiedBody)}`);
  const replayResponse = await fetch(endpoint, {
    method: "POST",
    headers: { Cookie: assignedAgentCookie, "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
  });
  assert.equal(replayResponse.status, 400, "A used PIN was accepted again through the agent HTTP route.");

  // Buyer A can read only their own order through authenticated PostgREST RLS.
  const buyerClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const otherBuyerClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const [{ data: buyerSession, error: buyerAuthError }, { data: otherSession, error: otherAuthError }] = await Promise.all([
    buyerClient.auth.signInWithPassword({ email: buyer.email, password: buyer.password }),
    otherBuyerClient.auth.signInWithPassword({ email: otherBuyer.email, password: otherBuyer.password }),
  ]);
  if (buyerAuthError) throw buyerAuthError;
  if (otherAuthError) throw otherAuthError;
  const [{ data: ownOrder, error: ownError }, { data: foreignOrder, error: foreignError }] = await Promise.all([
    buyerClient.from("orders").select("id").eq("id", orderId),
    otherBuyerClient.from("orders").select("id").eq("id", orderId),
  ]);
  if (ownError) throw ownError;
  if (foreignError) throw foreignError;
  assert.equal(ownOrder?.length, 1, "The owning buyer could not see their order.");
  assert.equal(foreignOrder?.length, 0, "A different buyer could see another buyer's order.");
  console.log("Prompt 4 PostgREST integration: PASS");
  console.log("- HTTP JSON bytea input/output round-trip and AES-GCM decryption");
  console.log("- Authenticated buyer PIN retrieval route and cross-buyer denial");
  console.log("- Missing and invalid PIN encryption key fail-closed behavior");
  console.log("- Authenticated delivery-agent session, assignment denial and replay rejection");
  console.log("- Authenticated buyer RLS ownership isolation");
} finally {
  for (const id of createdAgentSessions) await admin.from("seller_delivery_agent_sessions").delete().eq("id", id);
  for (const id of createdPolicyAcceptances) await admin.from("policy_acceptances").delete().eq("id", id);
  for (const id of createdOrders) {
    await admin.from("order_notifications").delete().eq("order_id", id);
    await admin.from("order_events").delete().eq("order_id", id);
    await admin.from("orders").delete().eq("id", id);
  }
  for (const id of createdAgents) await admin.from("seller_delivery_agents").delete().eq("id", id);
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
}
