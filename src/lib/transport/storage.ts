export const DRIVER_DOCUMENTS_BUCKET = "transport-driver-documents";
export const DRIVER_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const DRIVER_DOCUMENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export const DRIVER_DOCUMENT_ACCEPT = DRIVER_DOCUMENT_TYPES.join(",");

export type DriverDocumentKind = "face" | "vehicle";

export function buildDriverDocumentPath(
  userId: string,
  kind: DriverDocumentKind,
  extension = "jpg"
): string {
  const safeExt = extension === "png" || extension === "webp" ? extension : "jpg";
  return `${userId.toLowerCase()}/${kind}-${crypto.randomUUID()}.${safeExt}`;
}

export function isDriverDocumentPath(path: string, userId?: string): boolean {
  const pattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(face|vehicle)-[a-z0-9-]{1,60}\.(jpg|jpeg|png|webp)$/;
  if (!pattern.test(path)) return false;
  if (userId && !path.startsWith(`${userId.toLowerCase()}/`)) return false;
  return true;
}
