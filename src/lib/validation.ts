export function sanitizeNextPath(
  value: string | null | undefined,
  fallback = "/account"
): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (trimmed.length > 300) return fallback;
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

export function validateSellerFields(values: {
  sellerType: string;
  storeName: string;
  contactPhone: string;
  city: string;
  area: string;
  description: string;
  businessAddress: string;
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
  if (!isValidPhone(values.contactPhone)) {
    errors.contactPhone = "Enter a valid contact phone number.";
  }
  if (values.city.length < 2) {
    errors.city = "Enter the city or town where you operate.";
  } else if (values.city.length > 80) {
    errors.city = "Keep the city under 80 characters.";
  }
  if (values.area.length > 80) {
    errors.area = "Keep the area under 80 characters.";
  }
  if (values.description.length < 20) {
    errors.description = "Describe what you sell in at least 20 characters.";
  } else if (values.description.length > 1200) {
    errors.description = "Keep the description under 1,200 characters.";
  }
  if (values.sellerType === "business") {
    if (values.businessAddress.length < 5) {
      errors.businessAddress = "Enter the registered business address.";
    } else if (values.businessAddress.length > 240) {
      errors.businessAddress = "Keep the address under 240 characters.";
    }
  }

  return errors;
}
