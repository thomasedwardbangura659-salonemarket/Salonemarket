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
  if (webhookSecret.length < 32 || webhookSecret.length > 100) return null;
  return { accessToken, spaceId, webhookSecret };
}

export function getMonimeTestReturnBaseUrl(): string | null {
  // Vercel Preview builds also run with NODE_ENV=production. Use VERCEL_ENV
  // so a test checkout never redirects back to the live CITYMarket domain.
  if (process.env.VERCEL_ENV === "production") return "https://ctmarket.vercel.app";

  const previewHost = process.env.VERCEL_ENV === "preview"
    ? process.env.VERCEL_URL?.trim().toLowerCase() ?? ""
    : "";
  const configured = process.env.CITYMARKET_MONIME_TEST_RETURN_BASE_URL?.trim()
    || (previewHost ? `https://${previewHost}` : "http://localhost:3000");
  try {
    const url = new URL(configured);
    const host = url.hostname.toLowerCase();
    const localHost = host === "localhost" || host === "127.0.0.1";
    const tunnelHost = host.endsWith(".loca.lt") || host.endsWith(".ngrok-free.app") || host.endsWith(".ngrok.io");
    const canonicalHost = host === "ctmarket.vercel.app";
    const exactPreviewHost = Boolean(previewHost) && host === previewHost;
    if (!localHost && !tunnelHost && !canonicalHost && !exactPreviewHost) return null;
    if (url.protocol !== "https:" && !(localHost && url.protocol === "http:")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isMonimeTestCheckoutEnabled(): boolean {
  return getMonimeTestConfig() !== null && getMonimeTestReturnBaseUrl() !== null;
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
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${config.accessToken}`);
  headers.set("Monime-Space-Id", config.spaceId);
  headers.set("Monime-Version", API_VERSION);
  headers.set("Accept", "application/json");
  if (init.body) headers.set("Content-Type", "application/json");

  const response = await fetch(new URL(path, API_BASE), {
    ...init,
    cache: "no-store",
    headers,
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
    throw new Error(`Monime test API request failed (HTTP ${response.status}).`);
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
      name: `CITYMarket order ${input.orderId.slice(0, 8).toUpperCase()}`,
      description: "CITYMarket marketplace order payment — test environment",
      reference: input.merchantReference,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      lineItems: [{
        type: "custom",
        name: `CITYMarket order ${input.orderId.slice(0, 8).toUpperCase()}`,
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
  if (!/^(?:cos|sps|chk)-[A-Za-z0-9_-]{6,100}$/.test(sessionId)) {
    throw new Error("Invalid Monime checkout session reference.");
  }
  return monimeRequest<MonimeCheckoutSession>(
    `/v1/checkout-sessions/${encodeURIComponent(sessionId)}`,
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
    .update(`${timestampText}_`)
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
