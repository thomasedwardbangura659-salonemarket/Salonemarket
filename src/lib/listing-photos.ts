import { getSupabaseEnv } from "@/lib/supabase/config";

export const LISTING_PHOTO_BUCKET = "listing-photos";
export const MAX_LISTING_PHOTOS = 6;
export const MAX_LISTING_PHOTO_BYTES = 5 * 1024 * 1024;
export const LISTING_PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export const LISTING_PHOTO_ACCEPT = LISTING_PHOTO_TYPES.join(",");

const PHOTO_PATH_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$/;

export type ListingPhotoMimeType = (typeof LISTING_PHOTO_TYPES)[number];

export function isListingPhotoMimeType(
  value: string
): value is ListingPhotoMimeType {
  return LISTING_PHOTO_TYPES.includes(value as ListingPhotoMimeType);
}

export function extensionForMimeType(value: string): string | null {
  switch (value) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return null;
  }
}

export function isValidListingPhotoPath(path: string): boolean {
  return PHOTO_PATH_PATTERN.test(path);
}

export function isOwnedListingPhotoPath(
  path: string,
  userId: string
): boolean {
  if (!isValidListingPhotoPath(path)) return false;
  return path.startsWith(`${userId.toLowerCase()}/`);
}

export function buildListingPhotoPath(
  userId: string,
  mimeType: string
): string | null {
  const extension = extensionForMimeType(mimeType);
  if (!extension) return null;
  return `${userId.toLowerCase()}/${crypto.randomUUID()}.${extension}`;
}

export function listingPhotoPublicUrl(path: string): string | null {
  const env = getSupabaseEnv();
  if (!env) return null;
  const encodedPath = path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${env.url.replace(/\/+$/, "")}/storage/v1/object/public/${LISTING_PHOTO_BUCKET}/${encodedPath}`;
}
