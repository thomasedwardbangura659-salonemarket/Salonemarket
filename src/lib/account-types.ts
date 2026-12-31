export type AccountType = "customer" | "seller";
export type SellerType = "individual" | "business";
export type VerificationStatus = "pending" | "verified" | "rejected" | "suspended";

export type Profile = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  account_type: AccountType;
  district_id?: string | null;
  locality_id?: string | null;
  created_at: string;
  updated_at: string;
};

export type SellerProfile = {
  id: string;
  user_id: string;
  seller_type: SellerType;
  store_name: string;
  legal_name?: string | null;
  business_category?: string | null;
  contact_phone: string | null;
  whatsapp_order_notifications_opt_in?: boolean;
  whatsapp_order_notifications_opt_in_at?: string | null;
  city: string | null;
  area: string | null;
  description: string | null;
  business_address: string | null;
  district_id?: string | null;
  locality_id?: string | null;
  verification_status: VerificationStatus;
  verified_at: string | null;
  onboarding_status?: string | null;
  onboarding_submitted_at?: string | null;
  onboarding_approved_at?: string | null;
  profile_photo_path?: string | null;
  profile_photo_consent?: boolean | null;
  profile_photo_consent_at?: string | null;
  profile_photo_submitted_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type FormState = {
  status: "idle" | "success" | "error";
  message: string;
  publicUrl?: string;
  fieldErrors?: Record<string, string>;
};

export const initialFormState: FormState = {
  status: "idle",
  message: "",
};

export function accountTypeLabel(type: AccountType): string {
  return type === "seller" ? "Seller account" : "Customer account";
}

export function sellerTypeLabel(type: SellerType): string {
  return type === "business" ? "Registered business" : "Individual seller";
}

export function verificationMeta(status: VerificationStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "verified":
      return {
        label: "Verified",
        className: "border-green-200 bg-green-50 text-green-800",
      };
    case "rejected":
      return {
        label: "Needs attention",
        className: "border-red-200 bg-red-50 text-red-700",
      };
    case "suspended":
      return {
        label: "Suspended",
        className: "border-gray-300 bg-gray-100 text-gray-700",
      };
    default:
      return {
        label: "Pending review",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
  }
}

export function formatAccountDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}
