import "server-only";

import { normalizePhoneToE164, whatsAppNumberDigits } from "@/lib/transport/phone";

export type SellerOrderWhatsAppResult =
  | { status: "disabled"; reason: "missing_configuration" }
  | { status: "sent"; messageId: string | null }
  | { status: "failed"; reason: "invalid_phone" | "provider_error" };

type WhatsAppConfig = {
  phoneNumberId: string;
  accessToken: string;
  templateName: string;
  templateLanguage: string;
  graphApiVersion: string;
};

function getConfig(): WhatsAppConfig | null {
  const phoneNumberId = process.env.WHATSAPP_BUSINESS_PHONE_NUMBER_ID?.trim();
  const accessToken = process.env.WHATSAPP_BUSINESS_ACCESS_TOKEN?.trim();
  const templateName = process.env.WHATSAPP_SELLER_ORDER_TEMPLATE?.trim();
  const templateLanguage =
    process.env.WHATSAPP_SELLER_ORDER_TEMPLATE_LANGUAGE?.trim();
  const graphApiVersion = process.env.WHATSAPP_GRAPH_API_VERSION?.trim();

  if (
    !phoneNumberId ||
    !accessToken ||
    !templateName ||
    !templateLanguage ||
    !graphApiVersion
  ) {
    return null;
  }

  return {
    phoneNumberId,
    accessToken,
    templateName,
    templateLanguage,
    graphApiVersion,
  };
}

/**
 * Sends one approved WhatsApp template to a seller.
 *
 * The approved template must contain exactly one body text variable ({{1}}).
 * Its value is the complete order summary, including the CITYMarket order URL.
 * This function is server-only and never logs credentials or message contents.
 */
export async function sendSellerOrderWhatsAppNotification(input: {
  sellerPhone: string;
  orderSummary: string;
}): Promise<SellerOrderWhatsAppResult> {
  const config = getConfig();
  if (!config) return { status: "disabled", reason: "missing_configuration" };

  const normalizedPhone = normalizePhoneToE164(input.sellerPhone);
  if (!normalizedPhone) return { status: "failed", reason: "invalid_phone" };

  const endpoint = `https://graph.facebook.com/${config.graphApiVersion}/${config.phoneNumberId}/messages`;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: whatsAppNumberDigits(normalizedPhone),
        type: "template",
        template: {
          name: config.templateName,
          language: { code: config.templateLanguage },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: input.orderSummary.slice(0, 4000) },
              ],
            },
          ],
        },
      }),
    });

    if (!response.ok) {
      // Do not expose provider response bodies, which can contain operational data.
      return { status: "failed", reason: "provider_error" };
    }

    const payload = (await response.json()) as {
      messages?: Array<{ id?: string }>;
    };
    return {
      status: "sent",
      messageId: payload.messages?.[0]?.id ?? null,
    };
  } catch {
    return { status: "failed", reason: "provider_error" };
  }
}
