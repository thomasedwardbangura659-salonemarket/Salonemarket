/**
 * CITYMarket external payment boundary.
 *
 * This module intentionally contains no live provider implementation.
 * All external provider calls must be server-side and must not move funds
 * until a provider is approved and explicitly enabled in a later phase.
 */
export type PaymentProviderCode =
  | "orange_money"
  | "afrimoney"
  | "monime"
  | "tenkipay"
  | "smartpay";

export type PaymentEnvironment = "test" | "live";

export type NormalizedPaymentStatus =
  | "created"
  | "pending"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired"
  | "refunded"
  | "partially_refunded"
  | "unknown";

export type MoneyAmount = {
  /** Integer minor units. Never use floating-point values for provider amounts. */
  minor: number;
  currency: "SLE";
};

export type CreatePaymentRequest = {
  orderId: string;
  merchantReference: string;
  amount: MoneyAmount;
  idempotencyKey: string;
  returnUrl: string;
  cancelUrl: string;
};

export type ProviderCheckout = {
  provider: PaymentProviderCode | "simulator";
  environment: PaymentEnvironment;
  providerReference: string;
  merchantReference: string;
  status: NormalizedPaymentStatus;
  checkoutUrl: string | null;
  amount: MoneyAmount;
};

export type ProviderPaymentVerification = {
  provider: PaymentProviderCode | "simulator";
  environment: PaymentEnvironment;
  providerReference: string;
  merchantReference: string;
  status: NormalizedPaymentStatus;
  amount: MoneyAmount;
  verifiedAt: string;
  rawStatus: string;
};

export type RefundRequest = {
  originalProviderReference: string;
  merchantReference: string;
  amount: MoneyAmount;
  idempotencyKey: string;
  reason: string;
};

export type ProviderRefund = {
  provider: PaymentProviderCode | "simulator";
  environment: PaymentEnvironment;
  providerRefundReference: string;
  originalProviderReference: string;
  status: "pending" | "succeeded" | "failed" | "unknown";
  amount: MoneyAmount;
};

export interface PaymentProviderAdapter {
  readonly code: PaymentProviderCode | "simulator";
  readonly environment: PaymentEnvironment;
  createCheckout(request: CreatePaymentRequest): Promise<ProviderCheckout>;
  verifyPayment(providerReference: string): Promise<ProviderPaymentVerification>;
  requestRefund(request: RefundRequest): Promise<ProviderRefund>;
}

/**
 * Payments are disabled by default. "live" is deliberately rejected even if
 * someone sets the environment variable; no live adapter exists in Prompt 8.
 */
export function getCityMarketPaymentMode():
  | { mode: "disabled" }
  | { mode: "simulated" } {
  const configured = process.env.CITYMARKET_PAYMENT_MODE?.trim().toLowerCase();
  if (!configured || configured === "disabled") return { mode: "disabled" };
  if (configured === "simulated") return { mode: "simulated" };
  throw new Error(
    "CITYMarket external payments are disabled. Live payment mode is not implemented or authorised."
  );
}

function assertValidAmount(amount: MoneyAmount): void {
  if (
    amount.currency !== "SLE" ||
    !Number.isSafeInteger(amount.minor) ||
    amount.minor <= 0
  ) {
    throw new Error("Payment amount must be a positive integer number of SLE minor units.");
  }
}

function assertSafeReference(value: string, label: string): void {
  if (!/^[A-Za-z0-9._:-]{8,191}$/.test(value)) {
    throw new Error(`Invalid ${label}.`);
  }
}

/**
 * Deterministic, no-network simulator for automated tests and local QA.
 * It never calls a mobile-money network and never changes a real balance.
 */
export class SimulatedPaymentProvider implements PaymentProviderAdapter {
  readonly code = "simulator" as const;
  readonly environment = "test" as const;
  private readonly payments = new Map<string, ProviderPaymentVerification>();

  async createCheckout(request: CreatePaymentRequest): Promise<ProviderCheckout> {
    assertValidAmount(request.amount);
    assertSafeReference(request.merchantReference, "merchant reference");
    assertSafeReference(request.idempotencyKey, "idempotency key");
    const providerReference = `SIM-${request.idempotencyKey}`;
    if (!this.payments.has(providerReference)) {
      this.payments.set(providerReference, {
        provider: this.code,
        environment: this.environment,
        providerReference,
        merchantReference: request.merchantReference,
        status: "pending",
        amount: request.amount,
        verifiedAt: new Date(0).toISOString(),
        rawStatus: "SIMULATED_PENDING",
      });
    }
    const payment = this.payments.get(providerReference)!;
    return {
      provider: this.code,
      environment: this.environment,
      providerReference,
      merchantReference: payment.merchantReference,
      status: payment.status,
      checkoutUrl: null,
      amount: payment.amount,
    };
  }

  /** Explicitly inject a test-only provider outcome. This never contacts a network. */
  simulatePaymentResult(
    providerReference: string,
    status: "succeeded" | "failed" | "cancelled"
  ): ProviderPaymentVerification {
    assertSafeReference(providerReference, "provider reference");
    const existing = this.payments.get(providerReference);
    if (!existing) throw new Error("Simulated payment was not found.");
    if (existing.status !== "pending") {
      if (existing.status === status) return existing;
      throw new Error("A terminal simulated payment result cannot be changed.");
    }
    const updated: ProviderPaymentVerification = {
      ...existing,
      status,
      verifiedAt: new Date().toISOString(),
      rawStatus: `SIMULATED_${status.toUpperCase()}`,
    };
    this.payments.set(providerReference, updated);
    return updated;
  }

  async verifyPayment(providerReference: string): Promise<ProviderPaymentVerification> {
    assertSafeReference(providerReference, "provider reference");
    const payment = this.payments.get(providerReference);
    if (!payment) throw new Error("Simulated payment was not found.");
    return payment;
  }

  async requestRefund(request: RefundRequest): Promise<ProviderRefund> {
    assertValidAmount(request.amount);
    assertSafeReference(request.idempotencyKey, "idempotency key");
    assertSafeReference(request.merchantReference, "merchant reference");
    return {
      provider: this.code,
      environment: this.environment,
      providerRefundReference: `SIM-REFUND-${request.idempotencyKey}`,
      originalProviderReference: request.originalProviderReference,
      status: "pending",
      amount: request.amount,
    };
  }
}

/** Provider selection is intentionally limited to the test simulator. */
export function createPaymentProviderAdapter(): PaymentProviderAdapter | null {
  const mode = getCityMarketPaymentMode();
  if (mode.mode === "disabled") return null;
  return new SimulatedPaymentProvider();
}
