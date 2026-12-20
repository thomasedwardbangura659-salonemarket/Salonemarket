import { normalizePhoneToE164 } from "@/lib/transport/phone";

export function resolveSiteOrigin(requestUrl: string): string {
  const configured = (
    process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SITE_URL
  )?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") {
        return url.origin;
      }
    } catch {
      // Ignore malformed configuration and fall back to the request origin.
    }
  }
  return new URL(requestUrl).origin;
}

export function sanitizeNextPath(
  value: string | null | undefined,
  fallback = "/account"
): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (trimmed.length > 300) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return fallback;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return fallback;
  if (trimmed.includes("\\")) return fallback;
  if (
    trimmed === "/login" ||
    trimmed.startsWith("/login?") ||
    trimmed === "/register" ||
    trimmed.startsWith("/register?") ||
    trimmed.startsWith("/auth")
  ) {
    return fallback;
  }
  return trimmed;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

export function isValidPhone(value: string): boolean {
  return /^\+?[0-9][0-9\s()-]{6,19}$/.test(value.trim());
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

export function cleanText(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

export function validateFullName(value: string): string | null {
  if (value.length < 2) return "Enter your full name (at least 2 characters).";
  if (value.length > 120) return "Keep your name under 120 characters.";
  return null;
}

export function validatePassword(value: string): string | null {
  if (value.length < 8) return "Use at least 8 characters for your password.";
  if (value.length > 72) return "Keep your password under 72 characters.";
  return null;
}

export type ListingCondition = "New" | "Used" | "Refurbished" | "Service" | "Job";

export const LISTING_CONDITIONS: ListingCondition[] = [
  "New",
  "Used",
  "Refurbished",
  "Service",
  "Job",
];

export function isListingCondition(value: string): value is ListingCondition {
  return LISTING_CONDITIONS.includes(value as ListingCondition);
}

export function parseListingPrice(
  value: string
): { ok: true; value: number } | { ok: false; error: string } {
  const cleaned = value.replace(/[,\s]/g, "");
  if (!cleaned) {
    return { ok: false, error: "Enter a price in new Leones." };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return {
      ok: false,
      error: "Enter a valid price, for example 1500 or 1500.50.",
    };
  }
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, error: "Enter a valid price of zero or more." };
  }
  if (amount > 999999999999.99) {
    return { ok: false, error: "Enter a smaller price." };
  }
  return { ok: true, value: Math.round(amount * 100) / 100 };
}

export function validateSellerFields(values: {
  sellerType: string;
  storeName: string;
  legalName: string;
  contactPhone: string;
  district: string;
  locality: string;
  area: string;
  description: string;
  businessAddress: string;
  businessCategory: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};

  if (values.sellerType !== "individual" && values.sellerType !== "business") {
    errors.sellerType = "Choose whether you are an individual seller or a business.";
  }
  if (values.storeName.length < 2) {
    errors.storeName = "Enter your store or business name.";
  } else if (values.storeName.length > 120) {
    errors.storeName = "Keep the name under 120 characters.";
  }
  if (values.legalName.length < 2) {
    errors.legalName = "Enter your full legal name.";
  } else if (values.legalName.length > 120) {
    errors.legalName = "Keep your legal name under 120 characters.";
  }
  if (
    values.contactPhone.length > 30 ||
    !normalizePhoneToE164(values.contactPhone)
  ) {
    errors.contactPhone =
      "Enter a valid phone number, for example 076 123 456 or +232 76 123 456.";
  }
  if (!values.district) {
    errors.district = "Choose the district where you operate.";
  }
  if (!values.locality) {
    errors.locality = "Choose the town, city or community where you operate.";
  }
  if (values.area.length > 80) {
    errors.area = "Keep the area under 80 characters.";
  }
  if (values.businessAddress.length < 5) {
    errors.businessAddress = "Enter your physical business address.";
  } else if (values.businessAddress.length > 240) {
    errors.businessAddress = "Keep the address under 240 characters.";
  }
  if (values.businessCategory.length < 2) {
    errors.businessCategory = "Enter your business category.";
  } else if (values.businessCategory.length > 80) {
    errors.businessCategory = "Keep the business category under 80 characters.";
  }
  if (values.description.length < 20) {
    errors.description = "Describe what you sell in at least 20 characters.";
  } else if (values.description.length > 1200) {
    errors.description = "Keep the description under 1,200 characters.";
  }

  return errors;
}

export function validateCategorySuggestionFields(values: {
  name: string;
  description: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (values.name.length < 2) {
    errors.name = "Enter a category name (at least 2 characters).";
  } else if (values.name.length > 80) {
    errors.name = "Keep the category name under 80 characters.";
  }
  if (values.description.length < 10) {
    errors.description =
      "Describe what belongs in this category in at least 10 characters.";
  } else if (values.description.length > 600) {
    errors.description = "Keep the description under 600 characters.";
  }
  return errors;
}

export function validateListingFields(values: {
  title: string;
  description: string;
  priceError?: string;
  priceUnit: string;
  condition: string;
  category: string;
  district: string;
  locality: string;
  area: string;
  features: string[];
}): Record<string, string> {
  const errors: Record<string, string> = {};

  if (values.title.length < 3) {
    errors.title = "Enter a title (at least 3 characters).";
  } else if (values.title.length > 140) {
    errors.title = "Keep the title under 140 characters.";
  }
  if (values.description.length < 20) {
    errors.description = "Describe the item in at least 20 characters.";
  } else if (values.description.length > 4000) {
    errors.description = "Keep the description under 4,000 characters.";
  }
  if (values.priceError) {
    errors.price = values.priceError;
  }
  if (values.priceUnit.length > 30) {
    errors.priceUnit = "Keep the price unit under 30 characters.";
  }
  if (!isListingCondition(values.condition)) {
    errors.condition = "Choose a condition.";
  }
  if (!values.category) {
    errors.category = "Choose a category.";
  }
  if (!values.district) {
    errors.district = "Choose the district where the item is located.";
  }
  if (!values.locality) {
    errors.locality = "Choose the town, city or community where the item is located.";
  }
  if (values.area.length > 120) {
    errors.area = "Keep the area under 120 characters.";
  }
  if (values.features.length > 20) {
    errors.features = "Add no more than 20 key details.";
  } else if (values.features.some((feature) => feature.length > 120)) {
    errors.features = "Keep each key detail under 120 characters.";
  }

  return errors;
}
