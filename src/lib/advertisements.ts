import { getSupabaseEnv } from "@/lib/supabase/config";
import { isValidPhone } from "@/lib/validation";

export const ADVERTISEMENT_IMAGE_BUCKET = "advertisement-images";
export const ADVERTISEMENT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const ADVERTISEMENT_VIDEO_TYPES = ["video/mp4", "video/webm"] as const;
export const ADVERTISEMENT_MEDIA_TYPES = [...ADVERTISEMENT_IMAGE_TYPES, ...ADVERTISEMENT_VIDEO_TYPES] as const;
export const ADVERTISEMENT_IMAGE_ACCEPT = ADVERTISEMENT_MEDIA_TYPES.join(",");
export const ADVERTISEMENT_IMAGE_MAX_BYTES = 50 * 1024 * 1024;
export const ADVERTISEMENT_DEFAULT_DAYS = 1;
export const ADVERTISEMENT_RENEWAL_OPTIONS = [1] as const;
export const ADVERTISEMENT_MAX_LIVE = 10;

const ADVERTISEMENT_IMAGE_PATH_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp|mp4|webm)$/;

export type AdvertisementImageMimeType = (typeof ADVERTISEMENT_IMAGE_TYPES)[number];
export type AdvertisementVideoMimeType = (typeof ADVERTISEMENT_VIDEO_TYPES)[number];
export type AdvertisementMediaMimeType = (typeof ADVERTISEMENT_MEDIA_TYPES)[number];

export type AdvertisementStatus =
  | "published"
  | "paused"
  | "expired"
  | "removed";

export type AdvertisementRecord = {
  id: string;
  user_id: string;
  category_id: string;
  subcategory_id: string | null;
  title: string;
  description: string;
  contact_phone: string;
  contact_other: string | null;
  district_id: string;
  locality_id: string;
  area: string | null;
  image_path: string;
  status: string;
  expires_at: string;
  renewed_at?: string | null;
  moderation_note?: string | null;
  moderated_by?: string | null;
  moderated_at?: string | null;
  paused_by_moderation?: boolean | null;
  created_at: string;
  updated_at: string;
};

export function isAdvertisementImageMimeType(value: string): value is AdvertisementMediaMimeType {
  return ADVERTISEMENT_MEDIA_TYPES.includes(value as AdvertisementMediaMimeType);
}

export function isAdvertisementVideoPath(path: string): boolean {
  return /\\.(mp4|webm)$/i.test(path);
}

function imageExtension(value: string): string | null {
  switch (value) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    default:
      return null;
  }
}

export function isValidAdvertisementImagePath(path: string): boolean {
  return ADVERTISEMENT_IMAGE_PATH_PATTERN.test(path);
}

export function isOwnedAdvertisementImagePath(
  path: string,
  userId: string
): boolean {
  if (!isValidAdvertisementImagePath(path)) return false;
  return path.startsWith(`${userId.toLowerCase()}/`);
}

export function buildAdvertisementImagePath(
  userId: string,
  mimeType: string
): string | null {
  const extension = imageExtension(mimeType);
  if (!extension) return null;
  return `${userId.toLowerCase()}/${crypto.randomUUID()}.${extension}`;
}

export function advertisementImagePublicUrl(path: string): string | null {
  const env = getSupabaseEnv();
  if (!env) return null;
  const encodedPath = path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${env.url.replace(/\/+$/, "")}/storage/v1/object/public/${ADVERTISEMENT_IMAGE_BUCKET}/${encodedPath}`;
}

export function effectiveAdvertisementStatus(
  ad: Pick<AdvertisementRecord, "status" | "expires_at">
): AdvertisementStatus {
  if (ad.status === "published" && new Date(ad.expires_at).getTime() <= Date.now()) {
    return "expired";
  }
  if (
    ad.status === "published" ||
    ad.status === "paused" ||
    ad.status === "expired" ||
    ad.status === "removed"
  ) {
    return ad.status;
  }
  return "expired";
}

export function advertisementStatusMeta(status: AdvertisementStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "published":
      return {
        label: "Live",
        className: "border-green-200 bg-green-50 text-green-800",
      };
    case "paused":
      return {
        label: "Paused",
        className: "border-gray-300 bg-gray-100 text-gray-700",
      };
    case "removed":
      return {
        label: "Removed by admin",
        className: "border-red-200 bg-red-50 text-red-700",
      };
    default:
      return {
        label: "Expired",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
  }
}

export function formatAdvertisementDate(value: string | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export function advertisementExpiryMessage(
  ad: Pick<AdvertisementRecord, "status" | "expires_at" | "paused_by_moderation">
): string {
  const effective = effectiveAdvertisementStatus(ad);
  if (effective === "removed") return "This advertisement was removed by CTMarket.";
  if (effective === "paused") {
    if (ad.paused_by_moderation) {
      return "Paused by CTMarket staff. Contact CTMarket if you have questions about this pause.";
    }
    return `Paused. Expiry date: ${formatAdvertisementDate(ad.expires_at)}.`;
  }
  if (effective === "expired") {
    return "Expired. Renew it to show it to people again.";
  }
  const days = Math.ceil(
    (new Date(ad.expires_at).getTime() - Date.now()) / 86400000
  );
  if (days <= 1) return "Ends today or tomorrow.";
  return `Live for ${days} more ${days === 1 ? "day" : "days"} (until ${formatAdvertisementDate(ad.expires_at)}).`;
}

export function validateAdvertisementFields(values: {
  title: string;
  description: string;
  contactPhone: string;
  contactOther: string;
  category: string;
  district: string;
  locality: string;
  area: string;
  imagePath: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};

  if (values.title.length < 3) {
    errors.title = "Write a short title (at least 3 characters).";
  } else if (values.title.length > 120) {
    errors.title = "Keep the title under 120 characters.";
  }
  if (values.description.length < 10) {
    errors.description = "Write a short description (at least 10 characters).";
  } else if (values.description.length > 2000) {
    errors.description = "Keep the description under 2,000 characters.";
  }
  if (!values.contactPhone) {
    errors.contactPhone = "Enter a phone number people can call.";
  } else if (
    values.contactPhone.length > 30 ||
    !isValidPhone(values.contactPhone)
  ) {
    errors.contactPhone =
      "Enter a valid phone number, for example +232 76 123 456.";
  }
  if (values.contactOther.length > 120) {
    errors.contactOther = "Keep other contact details under 120 characters.";
  }
    if (values.area.length > 120) {
    errors.area = "Keep the area under 120 characters.";
  }
  if (!values.imagePath) {
    errors.image = "Add a photo or a video of up to 30 seconds.";
  }

  return errors;
}
