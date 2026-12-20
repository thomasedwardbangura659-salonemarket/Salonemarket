export function isMissingRelationError(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

export function isMissingColumnError(code: string | undefined): boolean {
  return code === "42703" || code === "PGRST204";
}

export function isMissingFunctionError(code: string | undefined): boolean {
  return code === "PGRST202" || code === "42883";
}

export function sanitizeSearchTerm(
  value: string | null | undefined,
  maxLength = 80
): string {
  if (!value) return "";
  return value
    .replace(/[^a-zA-Z0-9\s'.@_+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}
