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


// Configure the synthetic seller's delivery fee through the same authenticated
// seller RPC used by the application. The order trigger snapshots this quote.
const { error: sellerPricingProfileError } = await admin.from("seller_profiles").update({
  seller_type: "individual",
  store_name: "Prompt 7 Synthetic Refund Store " + suffix,
  contact_phone: "+232760000011",
  city: "Freetown",
  description: "Synthetic seller profile for the disposable refund test.",
  verification_status: "verified",
  verified_at: new Date().toISOString(),
  onboarding_status: "approved",
  onboarding_approved_at: new Date().toISOString(),
  legal_name: "Prompt 7 Synthetic Refund Seller",
}).eq("user_id", users.seller.id);
if (sellerPricingProfileError) throw sellerPricingProfileError;
const { error: sellerPricingError } = await seller.rpc("seller_set_delivery_fee", {
  p_delivery_fee: 5,
});
if (sellerPricingError) throw sellerPricingError;

// Exercise two independent service-role sessions racing the same due refund.
// All records are synthetic and exist only in this disposable Supabase stack.
const refundOrderId = randomUUID();
const acceptedAt = new Date(Date.now() - 73 * 60 * 60 * 1000).toISOString();
const { error: refundOrderError } = await admin.from("orders").insert({
  id: refundOrderId,
  buyer_id: users.buyer.id,
  seller_id: users.seller.id,
  status: "pending",
  accepted_at: acceptedAt,
  currency: "SLE",
  subtotal: 25,
  delivery_fee: 5,
  total: 30,
  contact_name: "Synthetic Refund Buyer",
  contact_phone: "+232760000012",
  delivery_district_id: district.id,
  delivery_address: "Synthetic refund test address, Freetown",
  idempotency_key: randomUUID(),
});
if (refundOrderError) throw refundOrderError;

console.log("Prompt 7 concurrent refund: creating buyer ledger account");
const { data: buyerLedgerAccount, error: buyerLedgerError } = await admin.rpc("financial_ensure_account", {
  p_owner_type: "buyer", p_owner_id: users.buyer.id, p_bucket: "pending",
});
if (buyerLedgerError) throw buyerLedgerError;
console.log("Prompt 7 concurrent refund: creating clearing account");
const { data: clearingAccount, error: clearingError } = await admin.rpc("financial_ensure_system_account", {
  p_owner_type: "clearing", p_bucket: "clearing",
});
if (clearingError) throw clearingError;
console.log("Prompt 7 concurrent refund: posting synthetic payment");
const { data: paymentId, error: paymentError } = await admin.rpc("financial_post_simulated_transaction", {
  p_reference: "P7-CONCURRENT-PAYMENT-" + suffix,
  p_idempotency_key: "p7-concurrent-payment:" + refundOrderId,
  p_transaction_type: "simulated_payment",
  p_order_id: refundOrderId,
  p_description: "Synthetic concurrent refund test payment.",
  p_created_by: null,
  p_entries: [
    { account_id: buyerLedgerAccount, direction: "debit", amount: 30 },
    { account_id: clearingAccount, direction: "credit", amount: 30 },
  ],
});
if (paymentError) throw paymentError;
console.log("Prompt 7 concurrent refund: recording due eligibility through the service worker");
const { data: recordedCount, error: recordError } = await admin.rpc("citymarket_record_failed_delivery_refunds");
if (recordError) throw recordError;
assert.equal(recordedCount, 1, "The 72-hour eligibility worker must record the synthetic overdue order.");

const workerOne = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const workerTwo = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
console.log("Prompt 7 concurrent refund: starting two independent batch workers");
const concurrentResults = await Promise.all([
  workerOne.rpc("citymarket_process_due_failed_delivery_refunds"),
  workerTwo.rpc("citymarket_process_due_failed_delivery_refunds"),
]);
for (const result of concurrentResults) {
  if (result.error) throw result.error;
}
assert.equal(concurrentResults[0].data + concurrentResults[1].data, 1,
  "Concurrent workers must process the same due refund only once.");
const { data: refundTransactions, error: refundTransactionsError } = await admin
  .from("financial_transactions").select("id").eq("order_id", refundOrderId).eq("transaction_type", "refund");
if (refundTransactionsError) throw refundTransactionsError;
assert.equal(refundTransactions.length, 1, "Concurrent workers must create exactly one refund transaction.");
const { data: refundEntries, error: refundEntriesError } = await admin
  .from("financial_ledger_entries").select("id,amount,direction").eq("transaction_id", refundTransactions[0].id);
if (refundEntriesError) throw refundEntriesError;
assert.equal(refundEntries.length, 2, "The single refund must create exactly two balanced ledger entries.");
const refundDebits = refundEntries.filter((entry) => entry.direction === "debit");
const refundCredits = refundEntries.filter((entry) => entry.direction === "credit");
assert.equal(refundDebits.length, 1, "The refund journal must contain one debit.");
assert.equal(refundCredits.length, 1, "The refund journal must contain one credit.");
assert.equal(Number(refundDebits[0].amount), 29.75, "The clearing debit must equal the SLE 29.75 eligible refund.");
assert.equal(Number(refundCredits[0].amount), 29.75, "The buyer credit must equal the SLE 29.75 eligible refund.");
assert.equal(refundDebits[0].amount, refundCredits[0].amount, "The refund journal must balance exactly.");
const { data: refundedOrder, error: refundedOrderError } = await admin.from("orders")
  .select("status").eq("id", refundOrderId).single();
if (refundedOrderError) throw refundedOrderError;
assert.equal(refundedOrder.status, "refunded", "The due failed-delivery order must be marked refunded after posting.");

// Verify full and partial approved-dispute refunds, plus return/replacement decisions.
async function createConfirmedDisputeCase(label) {
  const orderId = randomUUID();
  const { error: orderError } = await admin.from("orders").insert({
    id: orderId,
    buyer_id: users.buyer.id,
    seller_id: users.seller.id,
    status: "delivery_confirmed",
    accepted_at: new Date().toISOString(),
    delivery_confirmed_at: new Date().toISOString(),
    currency: "SLE",
    subtotal: 25,
    delivery_fee: 5,
    total: 30,
    contact_name: "Prompt 7 " + label + " Buyer",
    contact_phone: "+232760000013",
    delivery_district_id: district.id,
    delivery_address: "Synthetic " + label + " test address, Freetown",
    idempotency_key: randomUUID(),
  });
  if (orderError) throw orderError;
  const { data: caseId, error: openError } = await buyer.rpc("buyer_open_order_dispute", {
    p_order_id: orderId,
    p_category: "incorrect_item",
    p_description: "Synthetic " + label + " case used to verify the dispute decision workflow.",
  });
  if (openError) throw openError;
  return { orderId, caseId };
}

async function postSyntheticPayment(orderId, label) {
  const { data: transactionId, error } = await admin.rpc("financial_post_simulated_transaction", {
    p_reference: "P7-" + label.toUpperCase() + "-" + orderId,
    p_idempotency_key: "p7-" + label + ":" + orderId,
    p_transaction_type: "simulated_payment",
    p_order_id: orderId,
    p_description: "Synthetic " + label + " payment for disposable dispute refund testing.",
    p_created_by: null,
    p_entries: [
      { account_id: buyerLedgerAccount, direction: "debit", amount: 30 },
      { account_id: clearingAccount, direction: "credit", amount: 30 },
    ],
  });
  if (error) throw error;
  return transactionId;
}

async function approveAndProcessDisputeRefund(label, decision, amount, expectedOrderStatus) {
  const testCase = await createConfirmedDisputeCase(label);
  await postSyntheticPayment(testCase.orderId, label);
  const { error: decisionError } = await staffAdmin.rpc("admin_resolve_order_dispute", {
    p_dispute_id: testCase.caseId,
    p_decision: decision,
    p_reason: "Synthetic " + label + " approval for the isolated ledger refund test.",
    p_amount: amount,
  });
  if (decisionError) throw decisionError;
  const { data: transactionId, error: processError } = await admin.rpc("citymarket_process_approved_dispute_refund", {
    p_dispute_id: testCase.caseId,
  });
  if (processError) throw processError;
  assert.ok(transactionId, label + " dispute must create a ledger-backed refund.");
  const { data: retryTransactionId, error: retryError } = await admin.rpc("citymarket_process_approved_dispute_refund", {
    p_dispute_id: testCase.caseId,
  });
  if (retryError) throw retryError;
  assert.equal(retryTransactionId, transactionId, label + " refund processing must be idempotent.");
  const { data: transactions, error: transactionsError } = await admin.from("financial_transactions")
    .select("id").eq("order_id", testCase.orderId).eq("transaction_type", "refund");
  if (transactionsError) throw transactionsError;
  assert.equal(transactions.length, 1, label + " must create exactly one refund journal.");
  const { data: entries, error: entriesError } = await admin.from("financial_ledger_entries")
    .select("amount,direction").eq("transaction_id", transactionId);
  if (entriesError) throw entriesError;
  assert.equal(entries.length, 2, label + " refund journal must contain two entries.");
  assert.equal(entries.reduce((sum, entry) => sum + Number(entry.amount), 0), amount * 2,
    label + " refund journal must balance to the approved amount.");
  const { data: order, error: orderReadError } = await admin.from("orders")
    .select("status").eq("id", testCase.orderId).single();
  if (orderReadError) throw orderReadError;
  assert.equal(order.status, expectedOrderStatus, label + " must set the expected final order status.");
  const { data: dispute, error: disputeReadError } = await staffAdmin.from("order_disputes")
    .select("status,refund_transaction_id").eq("id", testCase.caseId).single();
  if (disputeReadError) throw disputeReadError;
  assert.equal(dispute.status, "resolved_buyer", label + " dispute must close after refund posting.");
  assert.equal(dispute.refund_transaction_id, transactionId);
}

console.log("Prompt 7 approved dispute refunds: testing full and partial decisions");
await approveAndProcessDisputeRefund("full-refund", "full_refund", 29.75, "refunded");
await approveAndProcessDisputeRefund("partial-refund", "partial_refund", 10, "delivery_confirmed");

async function verifyNonRefundDecision(label, decision, expectedDisputeStatus, expectedOrderStatus) {
  const testCase = await createConfirmedDisputeCase(label);
  const { error } = await staffAdmin.rpc("admin_resolve_order_dispute", {
    p_dispute_id: testCase.caseId,
    p_decision: decision,
    p_reason: "Synthetic " + label + " decision to verify the authorised case workflow.",
    p_amount: 0,
  });
  if (error) throw error;
  const { data: dispute, error: disputeError } = await staffAdmin.from("order_disputes")
    .select("status,decision").eq("id", testCase.caseId).single();
  if (disputeError) throw disputeError;
  assert.equal(dispute.status, expectedDisputeStatus);
  assert.equal(dispute.decision, decision);
  const { data: order, error: orderError } = await admin.from("orders")
    .select("status").eq("id", testCase.orderId).single();
  if (orderError) throw orderError;
  assert.equal(order.status, expectedOrderStatus);
}
console.log("Prompt 7 dispute outcomes: testing return and replacement decisions");
await verifyNonRefundDecision("return", "return", "return_required", "returned");
await verifyNonRefundDecision("replacement", "replacement", "replacement_approved", "disputed");

console.log("Prompt 7 private evidence integration: passed buyer upload + metadata, buyer/seller/admin read, outsider denial, and closed-case upload/metadata rejection, two-session concurrent refund idempotency, full/partial dispute refunds, return and replacement decisions.");
console.log("Only synthetic users, order and evidence were created in this disposable local Supabase instance.");
