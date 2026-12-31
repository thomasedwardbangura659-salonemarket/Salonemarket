"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/account-types";
import {
  isMissingColumnError,
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";
import {
  authoriseAdminAction,
  authoriseFounderAction,
  isAdminPermission,
  recordDeniedDbError,
} from "@/lib/admin-permissions";
import { isOrderStatus } from "@/lib/orders";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SELLER_DECISIONS = ["verified", "rejected", "suspended"] as const;
const ASSIGNABLE_ROLES = ["admin", "staff", "support"] as const;
const SELLER_STATUSES = [
  "pending",
  "verified",
  "rejected",
  "suspended",
  "incomplete",
  "approved",
  "revoked",
];
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LOCALITY_KINDS = [
  "city",
  "town",
  "community",
  "village",
  "neighbourhood",
];
const SUGGESTION_DECISIONS = ["approved", "rejected"] as const;
const LISTING_STATUSES = ["published", "unpublished", "removed"] as const;
const ADVERTISEMENT_STATUSES = ["published", "paused", "removed"] as const;

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function parseSortOrder(value: string): number | null {
  if (!value) return 0;
  if (!/^-?\d+$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < -10000 || parsed > 10000) {
    return null;
  }
  return parsed;
}

function revalidateMarketplace() {
  revalidatePath("/");
  revalidatePath("/products");
  revalidatePath("/categories");
  revalidatePath("/sell");
  revalidatePath("/account/profile");
  revalidatePath("/account/seller");
  revalidatePath("/account/my-listings/new");
}

function errorToken(code: string | undefined): string {
  switch (code) {
    case "42501":
      return "unauthorised";
    case "22023":
      return "invalid";
    case "P0002":
      return "not-found";
    case "23505":
      return "duplicate";
    case "23514":
      return "invalid-choice";
    case "42703":
    case "42883":
    case "42P01":
    case "PGRST202":
    case "PGRST204":
    case "PGRST205":
      return "migration";
    default:
      return "unknown";
  }
}

function sellersReturnUrl(
  key: "reviewed" | "error",
  value: string,
  formData: FormData
): string {
  const params = new URLSearchParams();
  params.set(key, value);

  const status = String(formData.get("returnStatus") ?? "");
  if (SELLER_STATUSES.includes(status)) params.set("status", status);

  const query = String(formData.get("returnQuery") ?? "").trim().slice(0, 80);
  if (query) params.set("q", query);

  const pageRaw = String(formData.get("returnPage") ?? "").trim();
  if (/^\d+$/.test(pageRaw)) {
    const page = Number(pageRaw);
    if (Number.isInteger(page) && page > 1) params.set("page", String(page));
  }

  return `/admin/sellers?${params.toString()}`;
}

function listingsReturnUrl(
  key: "moderated" | "error",
  value: string,
  formData: FormData
): string {
  const params = new URLSearchParams();
  params.set(key, value);

  const status = String(formData.get("returnStatus") ?? "");
  if (LISTING_STATUSES.includes(status as (typeof LISTING_STATUSES)[number])) {
    params.set("status", status);
  }

  const query = String(formData.get("returnQuery") ?? "").trim().slice(0, 80);
  if (query) params.set("q", query);

  const pageRaw = String(formData.get("returnPage") ?? "").trim();
  if (/^\d+$/.test(pageRaw)) {
    const page = Number(pageRaw);
    if (Number.isInteger(page) && page > 1) params.set("page", String(page));
  }

  return `/admin/listings?${params.toString()}`;
}

export async function moderateListingAction(formData: FormData): Promise<void> {
  const listingId = field(formData, "listingId");
  const decision = field(formData, "decision");
  const note = field(formData, "note");

  const auth = await authoriseAdminAction(
    "product_moderation",
    "listings",
    "admin_moderate_listing",
    listingId
  );
  if (!auth.ok) {
    redirect(listingsReturnUrl("error", "unauthorised", formData));
  }
  const { supabase } = auth;

  const invalid =
    !UUID_PATTERN.test(listingId) ||
    !LISTING_STATUSES.includes(
      decision as (typeof LISTING_STATUSES)[number]
    ) ||
    note.length > 500;

  if (invalid) {
    redirect(listingsReturnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("admin_moderate_listing", {
    p_listing_id: listingId,
    p_status: decision,
    p_note: note || null,
  });

  revalidateMarketplace();
  revalidatePath("/admin");
  revalidatePath("/admin/listings");
  revalidatePath("/admin/audit");
  revalidatePath("/account");
  revalidatePath("/account/my-listings");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "listings",
      "admin_moderate_listing",
      listingId
    );
    redirect(listingsReturnUrl("error", errorToken(error.code), formData));
  }

  redirect(listingsReturnUrl("moderated", decision, formData));
}

function advertisementsReturnUrl(
  key: "moderated" | "error",
  value: string,
  formData: FormData
): string {
  const params = new URLSearchParams();
  params.set(key, value);

  const status = String(formData.get("returnStatus") ?? "");
  if (
    ADVERTISEMENT_STATUSES.includes(
      status as (typeof ADVERTISEMENT_STATUSES)[number]
    ) ||
    status === "expired"
  ) {
    params.set("status", status);
  }

  const query = String(formData.get("returnQuery") ?? "").trim().slice(0, 80);
  if (query) params.set("q", query);

  const pageRaw = String(formData.get("returnPage") ?? "").trim();
  if (/^\d+$/.test(pageRaw)) {
    const page = Number(pageRaw);
    if (Number.isInteger(page) && page > 1) params.set("page", String(page));
  }

  return `/admin/advertisements?${params.toString()}`;
}

export async function moderateAdvertisementAction(
  formData: FormData
): Promise<void> {
  const adId = field(formData, "adId");
  const decision = field(formData, "decision");
  const note = field(formData, "note");

  const auth = await authoriseAdminAction(
    "advertisement_moderation",
    "advertisements",
    "admin_moderate_advertisement",
    adId
  );
  if (!auth.ok) {
    redirect(advertisementsReturnUrl("error", "unauthorised", formData));
  }
  const { supabase } = auth;

  const invalid =
    !UUID_PATTERN.test(adId) ||
    !ADVERTISEMENT_STATUSES.includes(
      decision as (typeof ADVERTISEMENT_STATUSES)[number]
    ) ||
    note.length > 500;

  if (invalid) {
    redirect(advertisementsReturnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("admin_moderate_advertisement", {
    p_ad_id: adId,
    p_status: decision,
    p_note: note || null,
  });

  revalidateMarketplace();
  revalidatePath("/advertisements");
  revalidatePath(`/advertisements/${adId}`);
  revalidatePath("/account", "layout");
  revalidatePath("/account/my-ads");
  revalidatePath("/admin");
  revalidatePath("/admin/advertisements");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "advertisements",
      "admin_moderate_advertisement",
      adId
    );
    redirect(advertisementsReturnUrl("error", errorToken(error.code), formData));
  }

  redirect(advertisementsReturnUrl("moderated", decision, formData));
}

function revalidateSellerAdmin() {
  revalidateMarketplace();
  revalidatePath("/admin");
  revalidatePath("/admin/sellers");
  revalidatePath("/admin/accounts");
  revalidatePath("/admin/audit");
  revalidatePath("/account", "layout");
  revalidatePath("/account/seller");
  revalidatePath("/account/seller/dashboard");
  revalidatePath("/account/my-listings");
  revalidatePath("/products/[slug]", "page");
}

export async function reviewSellerAction(formData: FormData): Promise<void> {
  const sellerId = String(formData.get("sellerId") ?? "");
  const decision = String(formData.get("decision") ?? "");

  const auth = await authoriseAdminAction(
    "seller_verification",
    "sellers",
    "admin_review_seller",
    sellerId
  );
  if (!auth.ok) {
    redirect(sellersReturnUrl("error", "unauthorised", formData));
  }
  const { supabase } = auth;

  if (
    !UUID_PATTERN.test(sellerId) ||
    !SELLER_DECISIONS.includes(
      decision as (typeof SELLER_DECISIONS)[number]
    )
  ) {
    redirect(sellersReturnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("admin_review_seller", {
    p_seller_id: sellerId,
    p_decision: decision,
  });

  revalidateSellerAdmin();

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "sellers",
      "admin_review_seller",
      sellerId
    );
    redirect(sellersReturnUrl("error", errorToken(error.code), formData));
  }

  redirect(sellersReturnUrl("reviewed", decision, formData));
}

export async function suspendSellerAction(formData: FormData): Promise<void> {
  const sellerId = String(formData.get("sellerId") ?? "");
  const reason = field(formData, "reason");

  const auth = await authoriseAdminAction(
    "seller_account_management",
    "sellers",
    "admin_suspend_seller",
    sellerId
  );
  if (!auth.ok) {
    redirect(sellersReturnUrl("error", "unauthorised", formData));
  }
  const { supabase } = auth;

  if (
    !UUID_PATTERN.test(sellerId) ||
    reason.length < 3 ||
    reason.length > 500
  ) {
    redirect(sellersReturnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("admin_suspend_seller", {
    p_seller_id: sellerId,
    p_reason: reason,
  });

  revalidateSellerAdmin();

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "sellers",
      "admin_suspend_seller",
      sellerId
    );
    redirect(sellersReturnUrl("error", errorToken(error.code), formData));
  }

  redirect(sellersReturnUrl("reviewed", "suspended", formData));
}

export async function reinstateSellerAction(formData: FormData): Promise<void> {
  const sellerId = String(formData.get("sellerId") ?? "");
  const reason = field(formData, "reason");

  const auth = await authoriseAdminAction(
    "seller_account_management",
    "sellers",
    "admin_reinstate_seller",
    sellerId
  );
  if (!auth.ok) {
    redirect(sellersReturnUrl("error", "unauthorised", formData));
  }
  const { supabase } = auth;

  if (!UUID_PATTERN.test(sellerId) || reason.length > 500) {
    redirect(sellersReturnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("admin_reinstate_seller", {
    p_seller_id: sellerId,
    p_reason: reason || null,
  });

  revalidateSellerAdmin();

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "sellers",
      "admin_reinstate_seller",
      sellerId
    );
    redirect(sellersReturnUrl("error", errorToken(error.code), formData));
  }

  redirect(sellersReturnUrl("reviewed", "reinstated", formData));
}

export async function revokeSellerAction(formData: FormData): Promise<void> {
  const sellerId = String(formData.get("sellerId") ?? "");
  const reason = field(formData, "reason");

  const auth = await authoriseAdminAction(
    "seller_account_management",
    "sellers",
    "admin_revoke_seller",
    sellerId
  );
  if (!auth.ok) {
    redirect(sellersReturnUrl("error", "unauthorised", formData));
  }
  const { supabase } = auth;

  if (
    !UUID_PATTERN.test(sellerId) ||
    reason.length < 3 ||
    reason.length > 500
  ) {
    redirect(sellersReturnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("admin_revoke_seller", {
    p_seller_id: sellerId,
    p_reason: reason,
  });

  revalidateSellerAdmin();

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "sellers",
      "admin_revoke_seller",
      sellerId
    );
    redirect(sellersReturnUrl("error", errorToken(error.code), formData));
  }

  redirect(sellersReturnUrl("reviewed", "revoked", formData));
}

export async function grantStaffRoleAction(formData: FormData): Promise<void> {
  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");

  const auth = await authoriseFounderAction(
    "staff",
    "admin_grant_staff_role",
    UUID_PATTERN.test(userId) ? userId : null
  );
  if (!auth.ok) {
    redirect("/admin/staff?error=unauthorised");
  }
  const { supabase } = auth;

  if (
    !UUID_PATTERN.test(userId) ||
    !ASSIGNABLE_ROLES.includes(role as (typeof ASSIGNABLE_ROLES)[number])
  ) {
    redirect("/admin/staff?error=invalid");
  }

  const { error } = await supabase.rpc("admin_grant_staff_role", {
    p_user_id: userId,
    p_role: role,
  });

  revalidatePath("/admin/staff");
  revalidatePath("/admin");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "staff",
      "admin_grant_staff_role",
      userId
    );
    redirect(`/admin/staff?error=${errorToken(error.code)}`);
  }

  redirect("/admin/staff?granted=1");
}

export async function revokeStaffRoleAction(formData: FormData): Promise<void> {
  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");

  const auth = await authoriseFounderAction(
    "staff",
    "admin_revoke_staff_role",
    UUID_PATTERN.test(userId) ? userId : null
  );
  if (!auth.ok) {
    redirect("/admin/staff?error=unauthorised");
  }
  const { supabase } = auth;

  if (
    !UUID_PATTERN.test(userId) ||
    !ASSIGNABLE_ROLES.includes(role as (typeof ASSIGNABLE_ROLES)[number])
  ) {
    redirect("/admin/staff?error=invalid");
  }

  const { error } = await supabase.rpc("admin_revoke_staff_role", {
    p_user_id: userId,
    p_role: role,
  });

  revalidatePath("/admin/staff");
  revalidatePath("/admin");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "staff",
      "admin_revoke_staff_role",
      userId
    );
    redirect(`/admin/staff?error=${errorToken(error.code)}`);
  }

  redirect("/admin/staff?revoked=1");
}

export async function grantStaffPermissionAction(
  formData: FormData
): Promise<void> {
  const userId = String(formData.get("userId") ?? "");
  const permission = String(formData.get("permission") ?? "");

  const auth = await authoriseFounderAction(
    "staff",
    "admin_grant_staff_permission",
    UUID_PATTERN.test(userId) ? userId : null
  );
  if (!auth.ok) {
    redirect("/admin/staff?error=unauthorised");
  }
  const { supabase } = auth;

  if (!UUID_PATTERN.test(userId) || !isAdminPermission(permission)) {
    redirect("/admin/staff?error=invalid");
  }

  const { error } = await supabase.rpc("admin_grant_staff_permission", {
    p_user_id: userId,
    p_permission: permission,
  });

  revalidatePath("/admin/staff");
  revalidatePath("/admin");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "staff",
      "admin_grant_staff_permission",
      userId
    );
    redirect(`/admin/staff?error=${errorToken(error.code)}`);
  }

  redirect("/admin/staff?permissionGranted=1");
}

export async function revokeStaffPermissionAction(
  formData: FormData
): Promise<void> {
  const userId = String(formData.get("userId") ?? "");
  const permission = String(formData.get("permission") ?? "");

  const auth = await authoriseFounderAction(
    "staff",
    "admin_revoke_staff_permission",
    UUID_PATTERN.test(userId) ? userId : null
  );
  if (!auth.ok) {
    redirect("/admin/staff?error=unauthorised");
  }
  const { supabase } = auth;

  if (!UUID_PATTERN.test(userId) || !isAdminPermission(permission)) {
    redirect("/admin/staff?error=invalid");
  }

  const { error } = await supabase.rpc("admin_revoke_staff_permission", {
    p_user_id: userId,
    p_permission: permission,
  });

  revalidatePath("/admin/staff");
  revalidatePath("/admin");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "staff",
      "admin_revoke_staff_permission",
      userId
    );
    redirect(`/admin/staff?error=${errorToken(error.code)}`);
  }

  redirect("/admin/staff?permissionRevoked=1");
}

export async function setStaffSuspendedAction(
  formData: FormData
): Promise<void> {
  const userId = String(formData.get("userId") ?? "");
  const suspendedRaw = field(formData, "suspended");
  const reason = field(formData, "reason");

  const auth = await authoriseFounderAction(
    "staff",
    "admin_set_staff_suspended",
    UUID_PATTERN.test(userId) ? userId : null
  );
  if (!auth.ok) {
    redirect("/admin/staff?error=unauthorised");
  }
  const { supabase } = auth;

  const suspended = suspendedRaw === "true";
  if (
    !UUID_PATTERN.test(userId) ||
    (suspendedRaw !== "true" && suspendedRaw !== "false") ||
    reason.length > 500 ||
    (suspended && reason.length < 3)
  ) {
    redirect("/admin/staff?error=invalid");
  }

  const { error } = await supabase.rpc("admin_set_staff_suspended", {
    p_user_id: userId,
    p_suspended: suspended,
    p_reason: reason || null,
  });

  revalidatePath("/admin/staff");
  revalidatePath("/admin");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "staff",
      "admin_set_staff_suspended",
      userId
    );
    redirect(`/admin/staff?error=${errorToken(error.code)}`);
  }

  redirect(
    suspended ? "/admin/staff?staffSuspended=1" : "/admin/staff?staffRestored=1"
  );
}

export async function createCategoryAction(formData: FormData): Promise<void> {
  const auth = await authoriseAdminAction(
    "category_management",
    "categories",
    "admin_create_category"
  );
  if (!auth.ok) {
    redirect("/admin/categories?error=unauthorised");
  }
  const { supabase } = auth;

  const name = field(formData, "name");
  const slug = field(formData, "slug").toLowerCase();
  const description = field(formData, "description");
  const tagline = field(formData, "tagline");
  const parentId = field(formData, "parentId");
  const sortOrder = parseSortOrder(field(formData, "sortOrder"));

  const invalid =
    name.length < 2 ||
    name.length > 80 ||
    description.length > 600 ||
    tagline.length > 120 ||
    sortOrder === null ||
    (slug !== "" && (slug.length > 80 || !SLUG_PATTERN.test(slug))) ||
    (parentId !== "" && !UUID_PATTERN.test(parentId));

  if (invalid) {
    redirect("/admin/categories?error=invalid");
  }

  const { error } = await supabase.rpc("admin_create_category", {
    p_name: name,
    p_slug: slug,
    p_description: description,
    p_tagline: tagline,
    p_parent_id: parentId || null,
    p_sort_order: sortOrder,
  });

  revalidateMarketplace();
  revalidatePath("/admin/categories");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "categories",
      "admin_create_category",
      null
    );
    redirect(`/admin/categories?error=${errorToken(error.code)}`);
  }

  redirect("/admin/categories?created=1");
}

export async function updateCategoryAction(formData: FormData): Promise<void> {
  const categoryId = field(formData, "categoryId");
  const name = field(formData, "name");
  const description = field(formData, "description");
  const tagline = field(formData, "tagline");
  const sortOrder = parseSortOrder(field(formData, "sortOrder"));

  const auth = await authoriseAdminAction(
    "category_management",
    "categories",
    "admin_update_category",
    UUID_PATTERN.test(categoryId) ? categoryId : null
  );
  if (!auth.ok) {
    redirect("/admin/categories?error=unauthorised");
  }
  const { supabase } = auth;

  const invalid =
    !UUID_PATTERN.test(categoryId) ||
    name.length < 2 ||
    name.length > 80 ||
    description.length > 600 ||
    tagline.length > 120 ||
    sortOrder === null;

  if (invalid) {
    redirect("/admin/categories?error=invalid");
  }

  const { error } = await supabase.rpc("admin_update_category", {
    p_category_id: categoryId,
    p_name: name,
    p_description: description,
    p_tagline: tagline,
    p_sort_order: sortOrder,
  });

  revalidateMarketplace();
  revalidatePath("/admin/categories");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "categories",
      "admin_update_category",
      categoryId
    );
    redirect(`/admin/categories?error=${errorToken(error.code)}`);
  }

  redirect("/admin/categories?updated=1");
}

export async function toggleCategoryAction(formData: FormData): Promise<void> {
  const categoryId = field(formData, "categoryId");
  const activeRaw = field(formData, "active");

  const auth = await authoriseAdminAction(
    "category_management",
    "categories",
    "admin_set_category_active",
    UUID_PATTERN.test(categoryId) ? categoryId : null
  );
  if (!auth.ok) {
    redirect("/admin/categories?error=unauthorised");
  }
  const { supabase } = auth;

  if (
    !UUID_PATTERN.test(categoryId) ||
    (activeRaw !== "true" && activeRaw !== "false")
  ) {
    redirect("/admin/categories?error=invalid");
  }

  const { error } = await supabase.rpc("admin_set_category_active", {
    p_category_id: categoryId,
    p_is_active: activeRaw === "true",
  });

  revalidateMarketplace();
  revalidatePath("/admin/categories");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "categories",
      "admin_set_category_active",
      categoryId
    );
    redirect(`/admin/categories?error=${errorToken(error.code)}`);
  }

  redirect("/admin/categories?updated=1");
}

export async function reviewCategorySuggestionAction(
  formData: FormData
): Promise<void> {
  const suggestionId = field(formData, "suggestionId");
  const decision = field(formData, "decision");
  const slug = field(formData, "slug").toLowerCase();
  const note = field(formData, "note");

  const auth = await authoriseAdminAction(
    "category_management",
    "categories",
    "admin_review_category_suggestion",
    UUID_PATTERN.test(suggestionId) ? suggestionId : null
  );
  if (!auth.ok) {
    redirect("/admin/categories?error=unauthorised");
  }
  const { supabase } = auth;

  const invalid =
    !UUID_PATTERN.test(suggestionId) ||
    !SUGGESTION_DECISIONS.includes(
      decision as (typeof SUGGESTION_DECISIONS)[number]
    ) ||
    note.length > 400 ||
    (decision === "approved" &&
      slug !== "" &&
      (slug.length > 80 || !SLUG_PATTERN.test(slug)));

  if (invalid) {
    redirect("/admin/categories?error=invalid");
  }

  const { error } = await supabase.rpc("admin_review_category_suggestion", {
    p_suggestion_id: suggestionId,
    p_decision: decision,
    p_slug: slug || null,
    p_note: note || null,
  });

  revalidateMarketplace();
  revalidatePath("/admin/categories");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "categories",
      "admin_review_category_suggestion",
      suggestionId
    );
    redirect(`/admin/categories?error=${errorToken(error.code)}`);
  }

  redirect(`/admin/categories?reviewed=${decision}`);
}

export async function createLocalityAction(formData: FormData): Promise<void> {
  const districtId = field(formData, "districtId");
  const name = field(formData, "name");
  const kind = field(formData, "kind") || "town";

  const auth = await authoriseAdminAction(
    "location_management",
    "locations",
    "admin_create_locality",
    UUID_PATTERN.test(districtId) ? districtId : null
  );
  if (!auth.ok) {
    redirect("/admin/locations?error=unauthorised");
  }
  const { supabase } = auth;

  const invalid =
    !UUID_PATTERN.test(districtId) ||
    name.length < 2 ||
    name.length > 80 ||
    !LOCALITY_KINDS.includes(kind);

  if (invalid) {
    redirect("/admin/locations?error=invalid");
  }

  const { error } = await supabase.rpc("admin_create_locality", {
    p_district_id: districtId,
    p_name: name,
    p_kind: kind,
  });

  revalidateMarketplace();
  revalidatePath("/admin/locations");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "locations",
      "admin_create_locality",
      districtId
    );
    redirect(`/admin/locations?error=${errorToken(error.code)}`);
  }

  redirect("/admin/locations?created=1");
}

export async function updateLocalityAction(formData: FormData): Promise<void> {
  const localityId = field(formData, "localityId");
  const name = field(formData, "name");
  const kind = field(formData, "kind") || "town";

  const auth = await authoriseAdminAction(
    "location_management",
    "locations",
    "admin_update_locality",
    UUID_PATTERN.test(localityId) ? localityId : null
  );
  if (!auth.ok) {
    redirect("/admin/locations?error=unauthorised");
  }
  const { supabase } = auth;

  const invalid =
    !UUID_PATTERN.test(localityId) ||
    name.length < 2 ||
    name.length > 80 ||
    !LOCALITY_KINDS.includes(kind);

  if (invalid) {
    redirect("/admin/locations?error=invalid");
  }

  const { error } = await supabase.rpc("admin_update_locality", {
    p_locality_id: localityId,
    p_name: name,
    p_kind: kind,
  });

  revalidateMarketplace();
  revalidatePath("/admin/locations");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "locations",
      "admin_update_locality",
      localityId
    );
    redirect(`/admin/locations?error=${errorToken(error.code)}`);
  }

  redirect("/admin/locations?updated=1");
}

export async function toggleLocalityAction(formData: FormData): Promise<void> {
  const localityId = field(formData, "localityId");
  const activeRaw = field(formData, "active");

  const auth = await authoriseAdminAction(
    "location_management",
    "locations",
    "admin_set_locality_active",
    UUID_PATTERN.test(localityId) ? localityId : null
  );
  if (!auth.ok) {
    redirect("/admin/locations?error=unauthorised");
  }
  const { supabase } = auth;

  if (
    !UUID_PATTERN.test(localityId) ||
    (activeRaw !== "true" && activeRaw !== "false")
  ) {
    redirect("/admin/locations?error=invalid");
  }

  const { error } = await supabase.rpc("admin_set_locality_active", {
    p_locality_id: localityId,
    p_is_active: activeRaw === "true",
  });

  revalidateMarketplace();
  revalidatePath("/admin/locations");
  revalidatePath("/admin/audit");

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "locations",
      "admin_set_locality_active",
      localityId
    );
    redirect(`/admin/locations?error=${errorToken(error.code)}`);
  }

  redirect("/admin/locations?updated=1");
}

function adminOrderErrorMessage(
  code: string | undefined,
  message: string | undefined
): string {
  if (
    isMissingRelationError(code) ||
    isMissingFunctionError(code) ||
    isMissingColumnError(code)
  ) {
    return "Order management needs the latest marketplace database migration before it can be used.";
  }
  if (code === "42501" || code === "PGRST301") {
    return message && message.length > 0 && message.length < 200
      ? message
      : "You do not have permission to manage orders.";
  }
  if (code === "22023" || code === "P0002" || code === "23514") {
    return message && message.length > 0 && message.length < 300
      ? message
      : "That order status change is not valid.";
  }
  return "The order status could not be updated. Please try again.";
}

export async function adminUpdateOrderStatusAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const orderId = field(formData, "orderId");
  const status = field(formData, "status");
  const note = field(formData, "note");

  if (!UUID_PATTERN.test(orderId)) {
    return { status: "error", message: "Order not found." };
  }

  const auth = await authoriseAdminAction(
    "order_management",
    "orders",
    "admin_update_order_status",
    orderId
  );
  if (!auth.ok) {
    return { status: "error", message: auth.message };
  }
  const { supabase } = auth;

  if (!isOrderStatus(status)) {
    return { status: "error", message: "Choose a valid order status." };
  }
  if (note.length > 500) {
    return {
      status: "error",
      message: "Keep the status note under 500 characters.",
      fieldErrors: { note: "Keep the status note under 500 characters." },
    };
  }
  if (status === "cancelled" && note.length < 1) {
    return {
      status: "error",
      message: "Add a short reason when cancelling an order.",
      fieldErrors: { note: "Add a short reason when cancelling an order." },
    };
  }

  const { error } = await supabase.rpc("admin_update_order_status", {
    p_order_id: orderId,
    p_status: status,
    p_note: note || null,
  });

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "orders",
      "admin_update_order_status",
      orderId
    );
    return {
      status: "error",
      message: adminOrderErrorMessage(error.code, error.message),
    };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/audit");
  revalidatePath("/account/orders");
  revalidatePath("/account/orders/[id]", "page");
  revalidatePath("/account/seller/orders");
  revalidatePath("/account/seller/orders/[id]", "page");
  revalidatePath("/account/seller/dashboard");
  revalidateMarketplace();
  revalidatePath("/products/[slug]", "page");

  return { status: "success", message: "Order status updated." };
}

function adminAccountErrorMessage(
  code: string | undefined,
  message: string | undefined
): string {
  if (
    isMissingRelationError(code) ||
    isMissingFunctionError(code) ||
    isMissingColumnError(code)
  ) {
    return "Account access controls need the latest marketplace database migration before they can be used.";
  }
  if (code === "42501" || code === "PGRST301") {
    return message && message.length > 0 && message.length < 200
      ? message
      : "You do not have permission to manage accounts.";
  }
  if (code === "22023" || code === "P0002" || code === "23514") {
    return message && message.length > 0 && message.length < 300
      ? message
      : "That account change is not valid.";
  }
  return "The account could not be updated. Please try again.";
}

export async function adminSetAccountSuspensionAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const userId = field(formData, "userId");
  const suspendedRaw = field(formData, "suspended");
  const reason = field(formData, "reason");

  if (!UUID_PATTERN.test(userId)) {
    return { status: "error", message: "Account not found." };
  }

  const auth = await authoriseAdminAction(
    ["buyer_account_management", "seller_account_management"],
    "accounts",
    "admin_set_account_suspension",
    userId
  );
  if (!auth.ok) {
    return { status: "error", message: auth.message };
  }
  const { supabase } = auth;

  if (suspendedRaw !== "true" && suspendedRaw !== "false") {
    return { status: "error", message: "Choose suspend or restore." };
  }
  if (reason.length > 500) {
    return {
      status: "error",
      message: "Keep the reason under 500 characters.",
      fieldErrors: { reason: "Keep the reason under 500 characters." },
    };
  }
  const suspended = suspendedRaw === "true";
  if (suspended && reason.length < 3) {
    return {
      status: "error",
      message: "Enter a suspension reason between 3 and 500 characters.",
      fieldErrors: {
        reason: "Enter a suspension reason between 3 and 500 characters.",
      },
    };
  }

  const { error } = await supabase.rpc("admin_set_account_suspension", {
    p_user_id: userId,
    p_suspended: suspended,
    p_reason: reason || null,
  });

  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "accounts",
      "admin_set_account_suspension",
      userId
    );
    return {
      status: "error",
      message: adminAccountErrorMessage(error.code, error.message),
    };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/accounts");
  revalidatePath("/admin/audit");

  return {
    status: "success",
    message: suspended ? "Account suspended." : "Account restored.",
  };
}

export async function adminResolveOrderDisputeAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const disputeId = field(formData, "disputeId");
  const orderId = field(formData, "orderId");
  const decision = field(formData, "decision");
  const reason = field(formData, "reason");
  const amountRaw = field(formData, "amount");
  const amount = amountRaw === "" ? 0 : Number(amountRaw);
  if (!UUID_PATTERN.test(disputeId) || !UUID_PATTERN.test(orderId) ||
      !["full_refund", "partial_refund", "return", "replacement", "reject", "no_action"].includes(decision) ||
      reason.length < 10 || reason.length > 2000 ||
      !Number.isFinite(amount) || amount < 0 || Math.round(amount * 100) !== amount * 100) {
    return { status: "error", message: "Check the decision, reason and refund amount." };
  }
  const auth = await authoriseAdminAction(
    "order_management", "orders", "admin_resolve_order_dispute", disputeId
  );
  if (!auth.ok) return { status: "error", message: "You are not authorised to resolve this dispute." };
  const { error } = await auth.supabase.rpc("admin_resolve_order_dispute", {
    p_dispute_id: disputeId, p_decision: decision, p_reason: reason, p_amount: amount,
  });
  if (error) {
    await recordDeniedDbError(auth.supabase, error, "orders", "admin_resolve_order_dispute", disputeId);
    return { status: "error", message: error.message || "Could not record the dispute decision." };
  }
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  revalidatePath(`/account/orders/${orderId}`);
  revalidatePath(`/account/seller/orders/${orderId}`);
  revalidatePath("/admin/audit");
  return { status: "success", message: "Dispute decision recorded. Any approved refund remains pending ledger-backed processing." };
}
