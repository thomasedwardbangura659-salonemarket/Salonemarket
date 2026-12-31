import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyMonimeWebhookSignature } from "../../src/lib/payments/monime-webhook.mjs";
import {
  toMinorUnits,
  validatePaymentIntent,
  isTerminalPaymentStatus,
  mayReleaseAfterPayment,
  isDuplicateProviderEvent,
} from "../../src/lib/payments/core.mjs";

test("converts SLE major units to integer minor units", () => {
  assert.equal(toMinorUnits("12.34"), 1234);
  assert.equal(toMinorUnits(0.1), 10);
  assert.throws(() => toMinorUnits(0), /positive/);
  assert.throws(() => toMinorUnits("NaN"), /positive/);
  assert.throws(() => toMinorUnits("1.001"), /two decimal/);
});

test("only test-mode simulator and sandbox intents are accepted", () => {
  const base = { provider: "simulator", environment: "test", integrationMode: "simulated", amountMinor: 1000, currency: "SLE", idempotencyKey: "payment-order-123" };
  assert.equal(validatePaymentIntent(base).environment, "test");
  assert.throws(() => validatePaymentIntent({ ...base, environment: "live" }), /Only test/);
  assert.throws(() => validatePaymentIntent({ ...base, provider: "monime" }), /sandbox mode/);
  assert.throws(() => validatePaymentIntent({ ...base, amountMinor: 0 }), /positive integer/);
  assert.throws(() => validatePaymentIntent({ ...base, idempotencyKey: "short" }), /idempotency/);
});

test("terminal states are recognised", () => {
  assert.equal(isTerminalPaymentStatus("succeeded"), true);
  assert.equal(isTerminalPaymentStatus("processing"), false);
});

test("provider payment success alone never releases marketplace money", () => {
  assert.equal(mayReleaseAfterPayment({ paymentStatus: "succeeded", orderStatus: "pending", settlementCapability: "unknown" }), false);
  assert.equal(mayReleaseAfterPayment({ paymentStatus: "succeeded", orderStatus: "delivery_confirmed", settlementCapability: "unverified" }), false);
  assert.equal(mayReleaseAfterPayment({ paymentStatus: "succeeded", orderStatus: "delivery_confirmed", disputeStatus: "open", settlementCapability: "contractually_verified" }), false);
  assert.equal(mayReleaseAfterPayment({ paymentStatus: "succeeded", orderStatus: "delivery_confirmed", settlementCapability: "contractually_verified" }), true);
  assert.equal(mayReleaseAfterPayment({ paymentStatus: "failed", orderStatus: "delivery_confirmed", settlementCapability: "contractually_verified" }), false);
});

test("provider event IDs are deduplicated", () => {
  const seen = new Set(["evt-1"]);
  assert.equal(isDuplicateProviderEvent(seen, "evt-1"), true);
  assert.equal(isDuplicateProviderEvent(seen, "evt-2"), false);
});

test("Monime webhook verifier checks raw-body HMAC and timestamp tolerance", () => {
  const secret = "test-webhook-secret";
  const now = 1_800_000_000;
  const rawBody = Buffer.from('{"event":{"id":"evt-123","name":"payment.processing_completed"}}');
  const digest = createHmac("sha256", secret).update(`${now}_`).update(rawBody).digest("base64");
  const header = `t=${now},v1=${digest}`;

  assert.equal(verifyMonimeWebhookSignature(rawBody, header, secret, now), true);
  assert.equal(verifyMonimeWebhookSignature(Buffer.from(rawBody.toString() + " "), header, secret, now), false);
  assert.equal(verifyMonimeWebhookSignature(rawBody, `t=${now},v1=${digest}`, "wrong-secret", now), false);
  assert.equal(verifyMonimeWebhookSignature(rawBody, header, secret, now + 301), false);
  assert.equal(verifyMonimeWebhookSignature(rawBody, header, secret, now - 61), false);
  assert.equal(verifyMonimeWebhookSignature(rawBody, "malformed", secret, now), false);
  assert.equal(verifyMonimeWebhookSignature(rawBody, header, "", now), false);
});
