import type { SellerProfile, VerificationStatus } from "./account-types";

export type OnboardingStatus =
  | "incomplete"
  | "approved"
  | "suspended"
  | "revoked";

export const VERIFICATION_PHOTO_BUCKET = "seller-verification-photos";
export const VERIFICATION_PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];
export const VERIFICATION_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const VERIFICATION_PHOTO_PATH_PATTERN =
  /^[0-9a-f-]{36}\/[a-z0-9-]{1,80}\.(jpg|jpeg|png|webp)$/;

const PHONE_PATTERN = /^\+?[0-9][0-9\s()-]{6,19}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isOnboardingStatus(value: unknown): value is OnboardingStatus {
  return (
    value === "incomplete" ||
    value === "approved" ||
    value === "suspended" ||
    value === "revoked"
  );
}

export function onboardingMeta(status: OnboardingStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "approved":
      return {
        label: "Approved",
        className: "border-green-200 bg-green-50 text-green-800",
      };
    case "suspended":
      return {
        label: "Suspended",
        className: "border-gray-300 bg-gray-100 text-gray-700",
      };
    case "revoked":
      return {
        label: "Revoked",
        className: "border-red-200 bg-red-50 text-red-700",
      };
    default:
      return {
        label: "Profile incomplete",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
  }
}

export function effectiveOnboardingStatus(seller: {
  onboarding_status?: string | null;
  verification_status: VerificationStatus;
}): OnboardingStatus {
  if (isOnboardingStatus(seller.onboarding_status)) {
    return seller.onboarding_status;
  }
  switch (seller.verification_status) {
    case "verified":
      return "approved";
    case "suspended":
      return "suspended";
    default:
      return "incomplete";
  }
}

export function canManageSellerProfile(status: OnboardingStatus): boolean {
  return status === "incomplete" || status === "approved";
}

export function canManageListings(status: OnboardingStatus): boolean {
  return status === "incomplete" || status === "approved";
}

export function canPublishPublicly(status: OnboardingStatus): boolean {
  return status === "approved";
}

export function isSellerRestricted(status: OnboardingStatus): boolean {
  return status === "suspended" || status === "revoked";
}

export function verificationPhotoPathValid(
  path: string | null | undefined,
  userId: string | null | undefined
): boolean {
  if (!path || !userId) return false;
  const normalizedUser = userId.toLowerCase();
  if (!path.startsWith(`${normalizedUser}/`)) return false;
  if (path !== path.toLowerCase()) return false;
  return VERIFICATION_PHOTO_PATH_PATTERN.test(path);
}

export function buildVerificationPhotoPath(userId: string): string {
  return `${userId.toLowerCase()}/${crypto.randomUUID()}.jpg`;
}

export type OnboardingRequirementKey =
  | "legalName"
  | "storeName"
  | "contactPhone"
  | "email"
  | "businessLocation"
  | "businessAddress"
  | "businessCategory"
  | "description"
  | "livePhoto"
  | "photoConsent";

export type OnboardingRequirement = {
  key: OnboardingRequirementKey;
  label: string;
  hint: string;
  href: string;
  group: "details" | "photo" | "account";
};

export const ONBOARDING_REQUIREMENTS: OnboardingRequirement[] = [
  {
    key: "legalName",
    label: "Full legal name",
    hint: "The legal name of the person responsible for the store.",
    href: "/account/seller#business-details",
    group: "details",
  },
  {
    key: "storeName",
    label: "Business or shop name",
    hint: "The public name buyers see on your shop page.",
    href: "/account/seller#business-details",
    group: "details",
  },
  {
    key: "contactPhone",
    label: "Phone / WhatsApp number",
    hint: "A number buyers can use to reach you and send WhatsApp order enquiries.",
    href: "/account/seller#business-details",
    group: "details",
  },
  {
    key: "email",
    label: "Email address",
    hint: "The email address on your CITYMarket account.",
    href: "/account/profile",
    group: "account",
  },
  {
    key: "businessLocation",
    label: "Business location",
    hint: "The district and town, city or community where you operate.",
    href: "/account/seller#business-details",
    group: "details",
  },
  {
    key: "businessAddress",
    label: "Physical business address",
    hint: "The street or building address where your business operates.",
    href: "/account/seller#business-details",
    group: "details",
  },
  {
    key: "businessCategory",
    label: "Business category",
    hint: "The type of products or services you sell.",
    href: "/account/seller#business-details",
    group: "details",
  },
  {
    key: "description",
    label: "Business description",
    hint: "What you sell and how buyers can collect or receive items.",
    href: "/account/seller#business-details",
    group: "details",
  },
  {
    key: "livePhoto",
    label: "Live verification photo",
    hint: "A live photo of you taken with your device camera.",
    href: "/account/seller#live-photo",
    group: "photo",
  },
  {
    key: "photoConsent",
    label: "Permission to store photo",
    hint: "Your permission to store your photo privately.",
    href: "/account/seller#live-photo",
    group: "photo",
  },
];

function trimmed(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export function validSellerPhone(value: string | null | undefined): boolean {
  const phone = trimmed(value);
  return phone.length > 0 && phone.length <= 30 && PHONE_PATTERN.test(phone);
}

export function validSellerEmail(value: string | null | undefined): boolean {
  return EMAIL_PATTERN.test(trimmed(value));
}

export type OnboardingRequirementState = Record<OnboardingRequirementKey, boolean>;

export function onboardingRequirementState(
  seller: Partial<SellerProfile>,
  email: string | null | undefined
): OnboardingRequirementState {
  const legalName = trimmed(seller.legal_name);
  const storeName = trimmed(seller.store_name);
  const address = trimmed(seller.business_address);
  const category = trimmed(seller.business_category);
  const description = trimmed(seller.description);
  const photoPath = seller.profile_photo_path ?? "";
  const photoValid =
    Boolean(seller.user_id) &&
    verificationPhotoPathValid(photoPath, seller.user_id);

  return {
    legalName: legalName.length >= 2 && legalName.length <= 120,
    storeName: storeName.length >= 2 && storeName.length <= 120,
    contactPhone: validSellerPhone(seller.contact_phone),
    email: validSellerEmail(email),
    businessLocation: Boolean(seller.district_id && seller.locality_id),
    businessAddress: address.length >= 5 && address.length <= 240,
    businessCategory: category.length >= 2 && category.length <= 80,
    description: description.length >= 20 && description.length <= 1200,
    livePhoto: photoValid,
    photoConsent: seller.profile_photo_consent === true && photoValid,
  };
}

export type SellerOnboardingProgress = {
  status: OnboardingStatus;
  percent: number;
  completed: OnboardingRequirement[];
  outstanding: OnboardingRequirement[];
  detailsComplete: boolean;
  photoComplete: boolean;
  isApproved: boolean;
};

export function computeOnboardingProgress(
  seller: Partial<SellerProfile>,
  email: string | null | undefined
): SellerOnboardingProgress {
  const status = effectiveOnboardingStatus({
    onboarding_status: seller.onboarding_status,
    verification_status: seller.verification_status ?? "pending",
  });
  const state = onboardingRequirementState(seller, email);
  const completed = ONBOARDING_REQUIREMENTS.filter(
    (requirement) => state[requirement.key]
  );
  const detailsRequirements = ONBOARDING_REQUIREMENTS.filter(
    (requirement) => requirement.group !== "photo"
  );
  const detailsComplete = detailsRequirements.every(
    (requirement) => state[requirement.key]
  );
  const photoComplete = state.livePhoto && state.photoConsent;

  if (status === "approved") {
    return {
      status,
      percent: 100,
      completed: ONBOARDING_REQUIREMENTS,
      outstanding: [],
      detailsComplete: true,
      photoComplete: true,
      isApproved: true,
    };
  }

  const outstanding = ONBOARDING_REQUIREMENTS.filter(
    (requirement) => !state[requirement.key]
  );

  return {
    status,
    percent: Math.round(
      (completed.length / ONBOARDING_REQUIREMENTS.length) * 100
    ),
    completed,
    outstanding,
    detailsComplete,
    photoComplete,
    isApproved: false,
  };
}

export function onboardingWelcomeMessage(status: OnboardingStatus): string {
  switch (status) {
    case "approved":
      return "Congratulations! Your seller account is approved and your eligible products are now available to buyers.";
    case "suspended":
      return "Your seller account is suspended. Buyers cannot see your listings and selling tools are restricted.";
    case "revoked":
      return "Your seller privileges have been revoked. Buyers cannot see your listings and selling tools are restricted.";
    default:
      return "Welcome! Complete your seller profile to start selling on CITYMarket.";
  }
}
