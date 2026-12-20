const SIERRA_LEONE_CC = "232";

const NETWORK_PREFIXES = ["21", "22", "23", "24", "25", "26", "27", "29", "30", "31", "32", "33", "34", "35", "36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46", "47", "48", "49", "50", "51", "52", "53", "54", "55", "56", "57", "58", "59", "60", "61", "62", "63", "64", "65", "66", "67", "68", "69", "70", "71", "72", "73", "74", "75", "76", "77", "78", "79", "80", "81", "82", "83", "84", "85", "86", "87", "88", "89"];

/**
 * Converts a Sierra Leone phone number typed in any common local format into
 * E.164 (+232XXXXXXXX). Returns null when the result is not a valid E.164 number.
 */
export function normalizePhoneToE164(input: string): string | null {
  if (typeof input !== "string") return null;
  let digits = input.replace(/[\s\-().]/g, "");
  if (!digits) return null;

  if (digits.startsWith("+")) {
    digits = "+" + digits.slice(1).replace(/\D/g, "");
  } else if (digits.startsWith("00")) {
    digits = "+" + digits.slice(2).replace(/\D/g, "");
  } else {
    digits = digits.replace(/\D/g, "");
    if (digits.startsWith("0")) {
      if (digits.length !== 9 || !isSierraLeoneNetwork(digits.slice(1))) {
        return null;
      }
      digits = `+${SIERRA_LEONE_CC}${digits.slice(1)}`;
    } else if (digits.startsWith(SIERRA_LEONE_CC) && digits.length === 11) {
      if (!isSierraLeoneNetwork(digits.slice(3))) return null;
      digits = `+${digits}`;
    } else if (digits.length === 8 && isSierraLeoneNetwork(digits)) {
      digits = `+${SIERRA_LEONE_CC}${digits}`;
    } else {
      return null;
    }
  }

  return /^\+[1-9][0-9]{7,14}$/.test(digits) ? digits : null;
}

function isSierraLeoneNetwork(localDigits: string): boolean {
  return NETWORK_PREFIXES.includes(localDigits.slice(0, 2));
}

export function isE164Phone(value: string | null | undefined): boolean {
  return typeof value === "string" && /^\+[1-9][0-9]{7,14}$/.test(value);
}

export function whatsAppNumberDigits(phoneE164: string): string {
  return phoneE164.replace(/[^0-9]/g, "");
}

/** Builds a wa.me link that opens WhatsApp directly to a registered number. */
export function buildWhatsAppLink(phoneE164: string, message?: string): string {
  const digits = whatsAppNumberDigits(phoneE164);
  const base = `https://wa.me/${digits}`;
  if (!message) return base;
  return `${base}?text=${encodeURIComponent(message)}`;
}

export function formatPhoneForDisplay(phoneE164: string): string {
  const digits = whatsAppNumberDigits(phoneE164);
  if (digits.startsWith(SIERRA_LEONE_CC) && digits.length === 11) {
    return `+${SIERRA_LEONE_CC} ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  }
  return phoneE164;
}
