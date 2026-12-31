import { randomUUID } from "node:crypto";
import type { PaymentIntentRequest, PaymentIntentResult, ProviderSettlementCapability } from "./provider";
import { validateTestAdapterInput } from "./provider";

export async function createSimulatedPayment(request: PaymentIntentRequest): Promise<PaymentIntentResult> {
  validateTestAdapterInput(request);
  return {
    internalReference: `CITY-PAY-TEST-${randomUUID()}`,
    providerReference: null,
    checkoutUrl: null,
    status: "pending",
    environment: "test",
    simulated: true,
  };
}

export async function getSimulatorSettlementCapability(): Promise<ProviderSettlementCapability> {
  return {
    supportsDelayedSettlement: false,
    supportsSplitPayouts: false,
    supportsRefunds: true,
    contractuallyVerified: false,
    evidenceReference: null,
  };
}
