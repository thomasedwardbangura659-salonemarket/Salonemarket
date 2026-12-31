const PROVIDERS = new Set(["simulator", "monime", "orange_money", "afrimoney", "bank", "aggregator"]);
const TERMINAL = new Set(["succeeded", "failed", "cancelled", "expired", "refunded"]);

export function toMinorUnits(amount, currency = "SLE") {
  if (currency !== "SLE") throw new Error("Unsupported currency.");
  const value = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(value) || value <= 0 || value > 999999999999.99) {
    throw new Error("Payment amount must be a positive, finite SLE amount.");
  }
  const scaled = Math.round((value + Number.EPSILON) * 100);
  if (Math.abs(value * 100 - scaled) > 1e-7) throw new Error("Payment amount has more than two decimal places.");
  return scaled;
}

export function validatePaymentIntent(input) {
  if (!input || typeof input !== "object") throw new Error("Payment intent is required.");
  if (!PROVIDERS.has(input.provider)) throw new Error("Unsupported payment provider.");
  if (input.environment !== "test") throw new Error("Only test payment environment is enabled.");
  if (input.provider === "simulator" && input.integrationMode !== "simulated") {
    throw new Error("Simulator provider must use simulated mode.");
  }
  if (input.provider !== "simulator" && input.integrationMode !== "sandbox") {
    throw new Error("External providers may only use sandbox mode.");
  }
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error("Amount must be a positive integer in minor units.");
  }
  if (input.currency !== "SLE") throw new Error("Only SLE is enabled.");
  if (typeof input.idempotencyKey !== "string" || input.idempotencyKey.trim().length < 12) {
    throw new Error("A stable idempotency key is required.");
  }
  return Object.freeze({ ...input, environment: "test" });
}

export function isTerminalPaymentStatus(status) {
  return TERMINAL.has(status);
}

export function mayReleaseAfterPayment({ paymentStatus, orderStatus, disputeStatus, settlementCapability }) {
  // A paid notification never releases marketplace allocations by itself.
  if (paymentStatus !== "succeeded") return false;
  if (disputeStatus && !["resolved_seller", "resolved_buyer", "closed_no_action"].includes(disputeStatus)) return false;
  if (!["delivery_confirmed", "delivered"].includes(orderStatus)) return false;
  // A provider must be contractually confirmed to support protected delayed settlement.
  return settlementCapability === "contractually_verified";
}

export function isDuplicateProviderEvent(existingEventIds, eventId) {
  return existingEventIds.has(eventId);
}
