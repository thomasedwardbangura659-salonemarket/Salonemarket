import { randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.API_URL ?? process.env.SUPABASE_URL;
const anon = process.env.ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
const service = process.env.SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anon || !service) throw new Error("Disposable Supabase credentials are required.");

const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const suffix = randomBytes(6).toString("hex");
const password = "P7-Evidence-" + randomBytes(18).toString("base64url") + "!";
const users = {};
async function makeUser(role) {
  const email = `p7-evidence-${role}-${suffix}@example.invalid`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: {
      full_name: "Prompt 7 Evidence " + role,
      account_type: role === "seller" ? "seller" : "customer",
      phone: role === "seller" ? "+232760000011" : "+232760000012",
      ...(role === "seller" ? { district_slug: "western-urban", area: "Freetown" } : {}),
    },
  });
  if (error) throw error;
  users[role] = { id: data.user.id, email, password };
  return users[role];
}
async function authenticatedClient(user) {
  const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw error;
  return client;
}

await Promise.all([makeUser("buyer"), makeUser("seller"), makeUser("outsider"), makeUser("admin")]);

// Create a disposable least-privilege staff account. This is local CI data only.
const { error: roleError } = await admin.from("staff_roles").insert({
  user_id: users.admin.id,
  role: "staff",
});
if (roleError) throw roleError;
const { error: permissionError } = await admin.from("admin_staff_permissions").insert({
  user_id: users.admin.id,
  permission: "order_management",
});
if (permissionError) throw permissionError;
const { data: district, error: districtError } = await admin.from("districts")
  .select("id").eq("slug", "western-urban").single();
if (districtError) throw districtError;

const orderId = randomUUID();
const { error: orderError } = await admin.from("orders").insert({
  id: orderId,
  buyer_id: users.buyer.id,
  seller_id: users.seller.id,
  status: "delivery_confirmed",
  currency: "SLE",
  subtotal: 25,
  delivery_fee: 5,
  total: 30,
  contact_name: "Synthetic Evidence Buyer",
  contact_phone: "+232760000012",
  delivery_district_id: district.id,
  delivery_address: "Synthetic test address, Freetown",
  idempotency_key: randomUUID(),
  delivery_confirmed_at: new Date().toISOString(),
});
if (orderError) throw orderError;

const buyer = await authenticatedClient(users.buyer);
const { data: disputeId, error: disputeError } = await buyer.rpc("buyer_open_order_dispute", {
  p_order_id: orderId,
  p_category: "incorrect_item",
  p_description: "Synthetic browser-independent test dispute for private evidence access.",
});
if (disputeError) throw disputeError;
assert.ok(disputeId, "Buyer dispute RPC must return a dispute ID.");

const evidencePath = `${disputeId}/${users.buyer.id}/evidence.txt`;
const { error: uploadError } = await buyer.storage.from("citymarket-dispute-evidence")
  .upload(evidencePath, new Blob(["Synthetic private dispute evidence."], { type: "text/plain" }), {
    upsert: false, contentType: "text/plain",
  });
if (uploadError) throw uploadError;

const { data: evidenceId, error: metadataError } = await buyer.rpc("order_dispute_add_evidence", {
  p_dispute_id: disputeId,
  p_evidence_kind: "other",
  p_storage_path: evidencePath,
  p_description: "Synthetic private evidence access test.",
});
if (metadataError) throw metadataError;
assert.ok(evidenceId, "Evidence metadata RPC must return an ID.");

const { data: buyerSigned, error: buyerReadError } = await buyer.storage
  .from("citymarket-dispute-evidence").createSignedUrl(evidencePath, 120);
assert.equal(buyerReadError, null, "Buyer participant must be able to read evidence.");
assert.ok(buyerSigned?.signedUrl, "Buyer must receive a short-lived signed URL.");

const seller = await authenticatedClient(users.seller);
const { data: sellerSigned, error: sellerReadError } = await seller.storage
  .from("citymarket-dispute-evidence").createSignedUrl(evidencePath, 120);
assert.equal(sellerReadError, null, "Seller participant must be able to read evidence.");
assert.ok(sellerSigned?.signedUrl, "Seller must receive a short-lived signed URL.");

const staffAdmin = await authenticatedClient(users.admin);
const { data: adminSigned, error: adminReadError } = await staffAdmin.storage
  .from("citymarket-dispute-evidence").createSignedUrl(evidencePath, 120);
assert.equal(adminReadError, null, "Order-management staff must be able to read dispute evidence.");
assert.ok(adminSigned?.signedUrl, "Authorised order-management staff must receive a short-lived signed URL.");

const outsider = await authenticatedClient(users.outsider);
const { data: outsiderSigned, error: outsiderReadError } = await outsider.storage
  .from("citymarket-dispute-evidence").createSignedUrl(evidencePath, 120);
assert.ok(outsiderReadError || !outsiderSigned?.signedUrl,
  "Unrelated account must not be able to read dispute evidence.");

// Closed disputes must reject new evidence uploads even for an existing participant.
const { error: closeError } = await staffAdmin.rpc("admin_resolve_order_dispute", {
  p_dispute_id: disputeId,
  p_decision: "reject",
  p_reason: "Synthetic test closure to verify evidence upload is blocked after a final decision.",
  p_amount: 0,
});
if (closeError) throw closeError;
const closedPath = `${disputeId}/${users.buyer.id}/closed-case.txt`;
const { error: closedUploadError } = await buyer.storage
  .from("citymarket-dispute-evidence")
  .upload(closedPath, new Blob(["Must not be accepted after case closure."], { type: "text/plain" }), {
    upsert: false, contentType: "text/plain",
  });
assert.ok(closedUploadError, "Closed disputes must reject new evidence uploads.");

const { error: closedMetadataError } = await buyer.rpc("order_dispute_add_evidence", {
  p_dispute_id: disputeId,
  p_evidence_kind: "other",
  p_storage_path: evidencePath,
  p_description: "Attempt to add evidence after case closure.",
});
assert.ok(closedMetadataError, "Closed disputes must reject new evidence metadata.");

console.log("Prompt 7 private evidence integration: passed buyer upload + metadata, buyer/seller/admin read, outsider denial, and closed-case upload/metadata rejection.");
console.log("Only synthetic users, order and evidence were created in this disposable local Supabase instance.");
