export function verifyMonimeWebhookSignature(
  rawBody: Uint8Array,
  signatureHeader: string | null | undefined,
  secret: string | null | undefined,
  nowSeconds?: number
): boolean;
