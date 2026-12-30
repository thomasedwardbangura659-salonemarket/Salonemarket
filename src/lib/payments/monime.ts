import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const API_BASE = "https://api.monime.io";
const API_VERSION = "caph.2025-08-23";

export type MonimeTestConfig = {
  accessToken: string;
  spaceId: string;
  webhookSecret: string;
};

export function getMonimeTestConfig(): MonimeTestConfig | null {
  if (process.env.CITYMARKET_MONIME_TEST_ENABLED !== "true") return null;
  const accessToken = process.env.CITYMARKET_MONIME_TEST_ACCESS_TOKEN?.trim() ?? "";
  const spaceId = process.env.CITYMARKET_MONIME_TEST_SPACE_ID?.trim() ?? "";
  const webhookSecret = process.env.CITYMARKET_MONIME_TEST_WEBHOOK_SECRET?.trim() ?? "";
  // Never allow a live Monime token through this adapter.
  if (!accessToken.startsWith("mon_test_")) return null;
  if (!/^spc-[A-Za-z0-9_-]{8,60}$/.test(spaceId)) return null;
  if (webhookSecret.length < 16) return null;
  return { accessToken, spaceId, webhookSecret };
}

export function isMonimeTestCheckoutEnabled(): boolean {
  return getMonimeTestConfig() !== null;
}

type MonimeEnvelope<T> = { success?: boolean; messages?: unknown[]; result?: T };

export type MonimeCheckoutSession = {
  id: string;
  status: string;
  reference?: string | null;
  redirectUrl?: string | null;
  lineItems?: { data?: Array<{
    price?: { currency?: string; value?: number };
    quantity?: number;
  }> };
};

async function monimeRequest<T>(
  path: string,
  config: MonimeTestConfig,
  init: RequestInit = {}
): Promise<T> {
  const response = await fetch(new URL(path, API_BASE), {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: \`Bearer \${config.accessToken}\`,
      "Monime-Space-Id": config.spaceId,
      "Monime-Version": API_VERSION,
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let parsed: MonimeEnvelope<T> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as MonimeEnvelope<T>) : null;
  } catch {
    throw new Error("Monime returned an unreadable response.");
  }
  if (!response.ok || !parsed?.success || !parsed.result) {
    throw new Error(\`Monime test API request failed (HTTP \${response.status}).\`);
  }
  return parsed.result;
}

export async function createMonimeTestCheckout(input: {
  orderId: string;
  merchantReference: string;
  idempotencyKey: string;
  amountMinor: number;
  successUrl: string;
  cancelUrl: string;
  config: MonimeTestConfig;
}): Promise<MonimeCheckoutSession> {
  return monimeRequest<MonimeCheckoutSession>("/v1/checkout-sessions", input.config, {
    method: "POST",
    headers: { "Idempotency-Key": input.idempotencyKey },
    body: JSON.stringify({
      name: \`CITYMarket order \${input.orderId.slice(0, 8).toUpperCase()}\`,
      description: "CITYMarket marketplace order payment — test environment",
      reference: input.merchantReference,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      lineItems: [{
        type: "custom",
        name: \`CITYMarket order \${input.orderId.slice(0, 8).toUpperCase()}\`,
        quantity: 1,
        price: { currency: "SLE", value: input.amountMinor },
      }],
      metadata: {
        citymarketOrderId: input.orderId,
        citymarketEnvironment: "test",
      },
    }),
  });
}

export async function retrieveMonimeTestCheckout(
  sessionId: string,
  config: MonimeTestConfig
): Promise<MonimeCheckoutSession> {
  if (!/^sps-[A-Za-z0-9_-]{6,80}$/.test(sessionId) && !/^chk-[A-Za-z0-9_-]{6,80}$/.test(sessionId)) {
    throw new Error("Invalid Monime checkout session reference.");
  }
  return monimeRequest<MonimeCheckoutSession>(
    \`/v1/checkout-sessions/\${encodeURIComponent(sessionId)}\`,
    config
  );
}

export function verifyMonimeWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  if (!signatureHeader || !secret) return false;
  const fields = new Map<string, string>();
  for (const part of signatureHeader.split(",")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    fields.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
  }
  const timestampText = fields.get("t");
  const signatureText = fields.get("v1");
  if (!timestampText || !signatureText || !/^\d{1,12}$/.test(timestampText)) return false;
  const timestamp = Number(timestampText);
  if (!Number.isSafeInteger(timestamp) || nowSeconds - timestamp > 300 || timestamp - nowSeconds > 60) return false;
  let received: Buffer;
  try {
    received = Buffer.from(signatureText, "base64");
  } catch {
    return false;
  }
  const expected = createHmac("sha256", secret)
    .update(\`\${timestampText}_\`)
    .update(rawBody)
    .digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function getMonimeCheckoutAmountMinor(session: MonimeCheckoutSession): number | null {
  const items = session.lineItems?.data;
  if (!items?.length) return null;
  let total = 0;
  for (const item of items) {
    if (item.price?.currency !== "SLE" || !Number.isSafeInteger(item.price.value) ||
        !Number.isSafeInteger(item.quantity) || (item.quantity ?? 0) < 1) return null;
    total += (item.price.value as number) * (item.quantity as number);
  }
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}
