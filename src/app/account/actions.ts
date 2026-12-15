"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { products as sampleProducts } from "@/data/catalog";
import type { FormState } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  getLocationDirectory,
  getPublicCategories,
  isDatabaseCategories,
  resolveLocationSelection,
  slugifySlug,
  type LocationDirectory,
  type MarketplaceCategory,
} from "@/lib/marketplace";
import {
  cleanText,
  isValidPhone,
  parseListingPrice,
  validateCategorySuggestionFields,
  validateFullName,
  validateListingFields,
  validateSellerFields,
} from "@/lib/validation";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sampleSlugs = new Set(sampleProducts.map((product) => product.slug));

function failure(
  message: string,
  fieldErrors?: Record<string, string>
): FormState {
  return { status: "error", message, fieldErrors };
}

function databaseMessage(code: string | undefined): string {
  if (code === "42P01" || code === "PGRST205") {
    return "The marketplace database tables are not available yet. Apply the SQL migrations in supabase/migrations.";
  }
  if (code === "42703" || code === "PGRST204") {
    return "The database needs the latest migration before this can be saved. Apply the SQL migrations in supabase/migrations.";
  }
  if (code === "42501" || code === "PGRST301") {
    return "You do not have permission to make this change.";
  }
  if (code === "23514") {
    return "Choose a valid town or community for the selected district.";
  }
  if (code === "23505") {
    return "That record already exists.";
  }
  return "We could not save your changes. Please try again.";
}

function locationFieldErrors(
  directory: LocationDirectory,
  district: string,
  locality: string,
  message: string
): Record<string, string> {
  const districtValid = directory.districts.some(
    (item) => item.slug === district
  );
  if (!district || !districtValid) return { district: message };
  if (!locality) return { locality: message };
  return { locality: message };
}

export async function updateProfileAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const fullName = cleanText(formData.get("fullName"));
  const phone = cleanText(formData.get("phone"));
  const district = cleanText(formData.get("district"));
  const locality = cleanText(formData.get("locality"));
  const directory = await getLocationDirectory();

  const fieldErrors: Record<string, string> = {};
  const nameError = validateFullName(fullName);
  if (nameError) fieldErrors.fullName = nameError;
  if (phone && !isValidPhone(phone)) {
    fieldErrors.phone = "Enter a valid phone number, for example +232 76 123 456.";
  }

  const match = resolveLocationSelection(directory, district, locality);
  if (!match.found) {
    Object.assign(
      fieldErrors,
      locationFieldErrors(directory, district, locality, match.error)
    );
  } else if (directory.source !== "database" && (district || locality)) {
    fieldErrors.district =
      "Location selection needs the location database migration. Apply supabase/migrations/20261214120000_locations.sql first.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return failure("Please correct the highlighted fields.", fieldErrors);
  }

  const location = match.found ? match.location : null;
  const payload: Record<string, unknown> = {
    full_name: fullName,
    phone: phone || null,
  };
  if (directory.source === "database") {
    payload.district_id = location?.districtId ?? null;
    payload.locality_id = location?.localityId ?? null;
  }

  const { data, error } = await supabase
    .from("profiles")
    .update(payload)
    .eq("id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return failure(databaseMessage(error.code));
  }

  if (!data) {
    const insertPayload: Record<string, unknown> = {
      id: user.id,
      full_name: fullName,
      email: user.email ?? "",
      phone: phone || null,
    };
    if (directory.source === "database") {
      insertPayload.district_id = location?.districtId ?? null;
      insertPayload.locality_id = location?.localityId ?? null;
    }
    const { error: insertError } = await supabase
      .from("profiles")
      .insert(insertPayload);
    if (insertError) {
      return failure(databaseMessage(insertError.code));
    }
  }

  revalidatePath("/account");
  revalidatePath("/account/profile");
  return { status: "success", message: "Your profile has been updated." };
}

function sellerValuesFromForm(formData: FormData) {
  return {
    sellerType: cleanText(formData.get("sellerType")),
    storeName: cleanText(formData.get("storeName")),
    contactPhone: cleanText(formData.get("contactPhone")),
    district: cleanText(formData.get("district")),
    locality: cleanText(formData.get("locality")),
    area: cleanText(formData.get("area")),
    description: cleanText(formData.get("description")),
    businessAddress: cleanText(formData.get("businessAddress")),
  };
}

async function prepareSellerPayload(formData: FormData) {
  const values = sellerValuesFromForm(formData);
  const fieldErrors = validateSellerFields(values);

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false as const,
      failure: failure("Please correct the highlighted fields.", fieldErrors),
    };
  }

  const directory = await getLocationDirectory();
  const match = resolveLocationSelection(
    directory,
    values.district,
    values.locality,
    { requireLocality: true }
  );

  if (!match.found) {
    return {
      ok: false as const,
      failure: failure("Please correct the highlighted fields.", {
        ...locationFieldErrors(
          directory,
          values.district,
          values.locality,
          match.error
        ),
      }),
    };
  }

  const location = match.location;
  if (!location) {
    return {
      ok: false as const,
      failure: failure("Please correct the highlighted fields.", {
        locality: "Choose the town, city or community where you operate.",
      }),
    };
  }

  const payload: Record<string, unknown> = {
    seller_type: values.sellerType,
    store_name: values.storeName,
    contact_phone: values.contactPhone,
    city: location.locality?.name ?? location.district.name,
    area: values.area || null,
    description: values.description,
    business_address:
      values.sellerType === "business" ? values.businessAddress : null,
  };
  if (directory.source === "database") {
    payload.district_id = location.districtId;
    payload.locality_id = location.localityId;
  }

  return { ok: true as const, payload, location };
}

export async function submitSellerAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const prepared = await prepareSellerPayload(formData);
  if (!prepared.ok) return prepared.failure;

  const { error } = await supabase.from("seller_profiles").insert({
    user_id: user.id,
    ...prepared.payload,
  });

  if (error) {
    if (error.code === "23505") {
      redirect("/account/seller");
    }
    return failure(databaseMessage(error.code));
  }

  revalidatePath("/account", "layout");
  revalidatePath("/sell");
  redirect("/account/seller?submitted=1");
}

export async function updateSellerAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const prepared = await prepareSellerPayload(formData);
  if (!prepared.ok) return prepared.failure;

  const { data, error } = await supabase
    .from("seller_profiles")
    .update(prepared.payload)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return failure(databaseMessage(error.code));
  }
  if (!data) {
    return failure(
      "We could not find your seller profile. Please submit it again."
    );
  }

  revalidatePath("/account", "layout");
  revalidatePath("/sell");
  redirect("/account/seller?updated=1");
}

export async function suggestCategoryAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const name = cleanText(formData.get("name"));
  const description = cleanText(formData.get("description"));
  const parentId = cleanText(formData.get("parentId"));

  const fieldErrors = validateCategorySuggestionFields({
    name,
    description,
  });
  if (parentId && !UUID_PATTERN.test(parentId)) {
    fieldErrors.parentId = "Choose a valid parent category.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return failure("Please correct the highlighted fields.", fieldErrors);
  }

  const { data: seller, error: sellerError } = await supabase
    .from("seller_profiles")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (sellerError) {
    return failure(databaseMessage(sellerError.code));
  }
  if (!seller) {
    return failure(
      "Set up your seller profile before suggesting a new category."
    );
  }

  const categories = await getPublicCategories();
  if (!isDatabaseCategories(categories)) {
    return failure(
      "Category suggestions need the category database migration. Apply supabase/migrations/20261214120100_categories.sql first."
    );
  }

  let resolvedParentId: string | null = null;
  if (parentId) {
    const parent = categories.find(
      (category) => category.id === parentId && category.parentSlug === null
    );
    if (!parent) {
      return failure("Please correct the highlighted fields.", {
        parentId: "Choose a valid parent category.",
      });
    }
    resolvedParentId = parent.id;
  }

  const { error } = await supabase.from("category_suggestions").insert({
    suggested_by: user.id,
    name,
    description,
    parent_id: resolvedParentId,
  });

  if (error) {
    if (error.code === "23505") {
      return failure(
        "You already have a pending suggestion with this name. Wait for an administrator to review it."
      );
    }
    return failure(databaseMessage(error.code));
  }

  revalidatePath("/account/seller");
  return {
    status: "success",
    message:
      "Your category suggestion was submitted. An administrator must approve it before it becomes public.",
  };
}

function parseFeatures(value: string): string[] {
  const seen = new Set<string>();
  const features: string[] = [];
  for (const raw of value.split(/\r?\n/)) {
    const item = raw.trim();
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    features.push(item);
  }
  return features;
}

export async function createListingAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const title = cleanText(formData.get("title"));
  const description = cleanText(formData.get("description"));
  const priceRaw = cleanText(formData.get("price"));
  const priceUnit = cleanText(formData.get("priceUnit"));
  const condition = cleanText(formData.get("condition"));
  const categorySlug = cleanText(formData.get("category"));
  const subcategorySlug = cleanText(formData.get("subcategory"));
  const districtSlug = cleanText(formData.get("district"));
  const localitySlug = cleanText(formData.get("locality"));
  const area = cleanText(formData.get("area"));
  const features = parseFeatures(cleanText(formData.get("features")));

  const priceResult = parseListingPrice(priceRaw);
  const fieldErrors = validateListingFields({
    title,
    description,
    priceError: priceResult.ok ? undefined : priceResult.error,
    priceUnit,
    condition,
    category: categorySlug,
    district: districtSlug,
    locality: localitySlug,
    area,
    features,
  });

  const categories = await getPublicCategories();
  if (!isDatabaseCategories(categories)) {
    return failure(
      "Listing creation needs the marketplace database migrations. Apply the SQL migrations in supabase/migrations first."
    );
  }
  const directory = await getLocationDirectory();
  if (directory.source !== "database") {
    return failure(
      "Listing creation needs the location database migration. Apply supabase/migrations/20261214120000_locations.sql first."
    );
  }

  let category: MarketplaceCategory | undefined;
  if (categorySlug) {
    category = categories.find(
      (item) => item.slug === categorySlug && item.parentSlug === null
    );
    if (!category) {
      fieldErrors.category = "Choose a valid category.";
    }
  }

  let subcategory: MarketplaceCategory | undefined;
  if (subcategorySlug) {
    subcategory = categories.find(
      (item) =>
        item.slug === subcategorySlug && item.parentSlug === categorySlug
    );
    if (!subcategory) {
      fieldErrors.subcategory =
        "Choose a subcategory that belongs to the selected category.";
    }
  }

  const match = resolveLocationSelection(
    directory,
    districtSlug,
    localitySlug,
    { requireLocality: true }
  );
  if (!match.found) {
    Object.assign(
      fieldErrors,
      locationFieldErrors(directory, districtSlug, localitySlug, match.error)
    );
  }

  if (Object.keys(fieldErrors).length > 0) {
    return failure("Please correct the highlighted fields.", fieldErrors);
  }

  if (!priceResult.ok) {
    return failure("Please correct the highlighted fields.", {
      price: priceResult.error,
    });
  }
  if (!category || !category.id) {
    return failure("Please correct the highlighted fields.", {
      category: "Choose a valid category.",
    });
  }
  const resolved = match.found ? match.location : null;
  if (!resolved || !resolved.districtId || !resolved.localityId) {
    return failure("Please correct the highlighted fields.", {
      locality: "Choose a town or community.",
    });
  }

  const { data: seller, error: sellerError } = await supabase
    .from("seller_profiles")
    .select("user_id, verification_status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (sellerError) {
    return failure(databaseMessage(sellerError.code));
  }
  if (!seller) {
    return failure("Set up your seller profile before posting a listing.");
  }
  if (seller.verification_status !== "verified") {
    return failure(
      "Your seller profile must be verified before you can post a listing."
    );
  }

  const baseSlug =
    slugifySlug(title).slice(0, 60).replace(/-+$/g, "") || "listing";
  let slug = "";
  for (let suffix = 1; suffix < 200; suffix += 1) {
    const candidate = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
    if (sampleSlugs.has(candidate)) continue;
    const { data: existing, error: slugError } = await supabase
      .from("listings")
      .select("id")
      .eq("slug", candidate)
      .maybeSingle();
    if (slugError) {
      return failure(databaseMessage(slugError.code));
    }
    if (!existing) {
      slug = candidate;
      break;
    }
  }
  if (!slug) {
    return failure(
      "We could not create a unique listing address. Try a different title."
    );
  }

  const { error } = await supabase.from("listings").insert({
    slug,
    seller_id: user.id,
    category_id: category.id,
    subcategory_id: subcategory?.id ?? null,
    title,
    description,
    price: priceResult.value,
    price_unit: priceUnit || null,
    condition,
    district_id: resolved.districtId,
    locality_id: resolved.localityId,
    area: area || null,
    features,
    status: "published",
  });

  if (error) {
    if (error.code === "42501") {
      return failure(
        "Your seller profile must be verified before you can post a listing."
      );
    }
    if (error.code === "23514") {
      return failure(
        "Choose an active category and a town or community that belongs to the selected district."
      );
    }
    return failure(databaseMessage(error.code));
  }

  revalidatePath("/");
  revalidatePath("/products");
  revalidatePath("/categories");
  revalidatePath(`/categories/${category.slug}`);
  if (subcategory) revalidatePath(`/categories/${subcategory.slug}`);
  revalidatePath("/account/my-listings");
  revalidatePath("/account", "layout");
  redirect("/account/my-listings?created=1");
}

export async function setListingStatusAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const listingId = cleanText(formData.get("listingId"));
  const status = cleanText(formData.get("status"));

  if (
    !UUID_PATTERN.test(listingId) ||
    (status !== "published" && status !== "unpublished")
  ) {
    return failure("That listing action is not valid.");
  }

  const { data: listing, error: fetchError } = await supabase
    .from("listings")
    .select("id")
    .eq("id", listingId)
    .eq("seller_id", user.id)
    .maybeSingle();
  if (fetchError) {
    return failure(databaseMessage(fetchError.code));
  }
  if (!listing) {
    return failure("We could not find that listing.");
  }

  if (status === "published") {
    const { data: seller, error: sellerError } = await supabase
      .from("seller_profiles")
      .select("verification_status")
      .eq("user_id", user.id)
      .maybeSingle();
    if (sellerError) {
      return failure(databaseMessage(sellerError.code));
    }
    if (!seller || seller.verification_status !== "verified") {
      return failure(
        "Your seller profile must be verified before you can publish a listing."
      );
    }
  }

  const { error } = await supabase
    .from("listings")
    .update({ status })
    .eq("id", listingId)
    .eq("seller_id", user.id);
  if (error) {
    return failure(databaseMessage(error.code));
  }

  revalidatePath("/");
  revalidatePath("/products");
  revalidatePath("/categories");
  revalidatePath("/account/my-listings");
  redirect(
    `/account/my-listings?${status === "published" ? "published" : "unpublished"}=1`
  );
}
