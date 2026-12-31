import {
  validatePaymentIntent,
  type PaymentProviderName,
} from "./core.mjs";

export type PaymentIntentRequest = {
  orderId: string;
  buyerId: string;
  amountMinor: number;
  currency: "SLE";
  idempotencyKey: string;
};

export type PaymentIntentResult = {
  internalReference: string;
  providerReference: string | null;
  checkoutUrl: string | null;
  status: "created" | "pending" | "requires_action" | "processing" | "succeeded" | "failed";
  environment: "test";
  simulated: true;
};

export type ProviderPaymentStatus = {
  providerReference: string;
  status: "pending" | "processing" | "succeeded" | "failed" | "cancelled" | "refunded";
  amountMinor: number;
  currency: "SLE";
};

export type ProviderSettlementCapability = {
  supportsDelayedSettlement: boolean;
  supportsSplitPayouts: boolean;
  supportsRefunds: boolean;
  contractuallyVerified: boolean;
  evidenceReference: string | null;
};

export interface PaymentProviderAdapter {
  readonly name: PaymentProviderName;
  createPayment(request: PaymentIntentRequest): Promise<PaymentIntentResult>;
  verifyPayment(providerReference: string): Promise<ProviderPaymentStatus>;
  requestRefund(providerReference: string, amountMinor: number, idempotencyKey: string): Promise<{ status: "pending" | "succeeded" | "failed"; providerReference: string | null }>;
  getSettlementCapability(): Promise<ProviderSettlementCapability>;
}

export function validateTestAdapterInput(request: PaymentIntentRequest) {
  return validatePaymentIntent({
    provider: "simulator",
    environment: "test",
    integrationMode: "simulated",
    amountMinor: request.amountMinor,
    currency: request.currency,
    idempotencyKey: request.idempotencyKey,
  });
}

/** No live adapters are registered in Prompt 8. */
export function getPaymentProvider(name: PaymentProviderName): never {
  throw new Error(`Payment provider "${name}" is not connected. Only the test simulator is available.`);
}
