export type PaymentProviderName = "simulator" | "monime" | "orange_money" | "afrimoney" | "bank" | "aggregator";
export type PaymentMode = "simulated" | "sandbox";
export type TestPaymentIntentInput = {
  provider: PaymentProviderName;
  environment: "test";
  integrationMode: PaymentMode;
  amountMinor: number;
  currency: "SLE";
  idempotencyKey: string;
  [key: string]: unknown;
};
export function toMinorUnits(amount: number | string, currency?: "SLE"): number;
export function validatePaymentIntent(input: TestPaymentIntentInput): Readonly<TestPaymentIntentInput>;
export function isTerminalPaymentStatus(status: string): boolean;
export function mayReleaseAfterPayment(input: {
  paymentStatus: string;
  orderStatus: string;
  disputeStatus?: string | null;
  settlementCapability: "unknown" | "not_supported" | "unverified" | "contractually_verified";
}): boolean;
export function isDuplicateProviderEvent(existingEventIds: Set<string>, eventId: string): boolean;
