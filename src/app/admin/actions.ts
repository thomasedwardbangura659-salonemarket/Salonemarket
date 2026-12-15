"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFounder } from "@/lib/founder";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SELLER_DECISIONS = ["verified", "rejected", "suspended"] as const;
const ASSIGNABLE_ROLES = ["admin", "staff", "support"] as const;
const SELLER_STATUSES = ["pending", "verified", "rejected", "suspended"];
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
  const { supabase } = await requireFounder();

  const listingId = field(formData, "listingId");
  const decision = field(formData, "decision");
  const note = field(formData, "note");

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
  revalidatePath("/account");
  revalidatePath("/account/my-listings");

  if (error) {
    redirect(listingsReturnUrl("error", errorToken(error.code), formData));
  }

  redirect(listingsReturnUrl("moderated", decision, formData));
}

export async function reviewSellerAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

  const sellerId = String(formData.get("sellerId") ?? "");
  const decision = String(formData.get("decision") ?? "");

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

  revalidatePath("/admin");
  revalidatePath("/admin/sellers");
  revalidatePath("/admin/accounts");

  if (error) {
    redirect(sellersReturnUrl("error", errorToken(error.code), formData));
  }

  redirect(sellersReturnUrl("reviewed", decision, formData));
}

export async function grantStaffRoleAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");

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

  if (error) {
    redirect(`/admin/staff?error=${errorToken(error.code)}`);
  }

  redirect("/admin/staff?granted=1");
}

export async function revokeStaffRoleAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");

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

  if (error) {
    redirect(`/admin/staff?error=${errorToken(error.code)}`);
  }

  redirect("/admin/staff?revoked=1");
}

export async function createCategoryAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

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

  if (error) {
    redirect(`/admin/categories?error=${errorToken(error.code)}`);
  }

  redirect("/admin/categories?created=1");
}

export async function updateCategoryAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

  const categoryId = field(formData, "categoryId");
  const name = field(formData, "name");
  const description = field(formData, "description");
  const tagline = field(formData, "tagline");
  const sortOrder = parseSortOrder(field(formData, "sortOrder"));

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

  if (error) {
    redirect(`/admin/categories?error=${errorToken(error.code)}`);
  }

  redirect("/admin/categories?updated=1");
}

export async function toggleCategoryAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

  const categoryId = field(formData, "categoryId");
  const activeRaw = field(formData, "active");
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

  if (error) {
    redirect(`/admin/categories?error=${errorToken(error.code)}`);
  }

  redirect("/admin/categories?updated=1");
}

export async function reviewCategorySuggestionAction(
  formData: FormData
): Promise<void> {
  const { supabase } = await requireFounder();

  const suggestionId = field(formData, "suggestionId");
  const decision = field(formData, "decision");
  const slug = field(formData, "slug").toLowerCase();
  const note = field(formData, "note");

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

  if (error) {
    redirect(`/admin/categories?error=${errorToken(error.code)}`);
  }

  redirect(`/admin/categories?reviewed=${decision}`);
}

export async function createLocalityAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

  const districtId = field(formData, "districtId");
  const name = field(formData, "name");
  const kind = field(formData, "kind") || "town";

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

  if (error) {
    redirect(`/admin/locations?error=${errorToken(error.code)}`);
  }

  redirect("/admin/locations?created=1");
}

export async function updateLocalityAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

  const localityId = field(formData, "localityId");
  const name = field(formData, "name");
  const kind = field(formData, "kind") || "town";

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

  if (error) {
    redirect(`/admin/locations?error=${errorToken(error.code)}`);
  }

  redirect("/admin/locations?updated=1");
}

export async function toggleLocalityAction(formData: FormData): Promise<void> {
  const { supabase } = await requireFounder();

  const localityId = field(formData, "localityId");
  const activeRaw = field(formData, "active");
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

  if (error) {
    redirect(`/admin/locations?error=${errorToken(error.code)}`);
  }

  redirect("/admin/locations?updated=1");
}
