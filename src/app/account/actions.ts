"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { products as sampleProducts } from "@/data/catalog";
import type { FormState, SellerProfile } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";
import {
  LISTING_PHOTO_BUCKET,
  MAX_LISTING_PHOTOS,
  isOwnedListingPhotoPath,
} from "@/lib/listing-photos";
import {
  canManageListings,
  effectiveOnboardingStatus,
  isSellerRestricted,
  verificationPhotoPathValid,
} from "@/lib/seller-onboarding";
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
import { normalizePhoneToE164 } from "@/lib/transport/phone";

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
  if (isMissingRelationError(code)) {
    return "Saving is not available right now. Please try again later.";
  }
  if (isMissingFunctionError(code)) {
    return "Completing your seller profile is not available right now. Please try again later.";
  }
  if (isMissingColumnError(code)) {
    return "Saving is not available right now. Please try again later.";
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

function serverErrorMessage(
  error: { code?: string; message?: string },
  fallback: string
): string {
  const code = error.code;
  if (code === "42501" || code === "PGRST301" || code === "22023" || code === "P0002") {
    const message = error.message?.trim();
    if (message && message.length > 0 && message.length <= 240) {
      return message;
    }
  }
  if (code === "23514") {
    const message = error.message?.trim();
    if (message && message.length > 0 && message.length <= 240) return message;
    return "The listing was rejected by a database validation rule. Please try again.";
  }
  return databaseMessage(code) ===
    "We could not save your changes. Please try again."
    ? fallback
    : databaseMessage(code);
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
      "We could not save your location right now. Please try again later.";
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
    legalName: cleanText(formData.get("legalName")),
    contactPhone: cleanText(formData.get("contactPhone")),
    district: cleanText(formData.get("district")),
    locality: cleanText(formData.get("locality")),
    area: cleanText(formData.get("area")),
    description: cleanText(formData.get("description")),
    businessAddress: cleanText(formData.get("businessAddress")),
    businessCategory: cleanText(formData.get("businessCategory")),
  };
}

async function saveSellerDetails(
  formData: FormData
): Promise<{ ok: true } | { ok: false; failure: FormState }> {
  const { supabase } = await requireUser();
  const values = sellerValuesFromForm(formData);
  const fieldErrors = validateSellerFields(values);

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      failure: failure("Please correct the highlighted fields.", fieldErrors),
    };
  }

  const normalizedPhone = normalizePhoneToE164(values.contactPhone);
  if (!normalizedPhone) {
    return {
      ok: false,
      failure: failure("Please correct the highlighted fields.", {
        contactPhone:
          "Enter a valid phone number, for example 076 123 456 or +232 76 123 456.",
      }),
    };
  }

  const directory = await getLocationDirectory();
  if (directory.source !== "database") {
    return {
      ok: false,
      failure: failure(
        "Your seller profile cannot be saved right now. Please try again later."
      ),
    };
  }

  const match = resolveLocationSelection(
    directory,
    values.district,
    values.locality,
    { requireLocality: true }
  );

  if (!match.found) {
    return {
      ok: false,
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
  if (
    !location ||
    !location.districtId ||
    !location.localityId
  ) {
    return {
      ok: false,
      failure: failure("Please correct the highlighted fields.", {
        locality: "Choose the town, city or community where you operate.",
      }),
    };
  }

  const { error } = await supabase.rpc("seller_save_onboarding_details", {
    p_seller_type: values.sellerType,
    p_store_name: values.storeName,
    p_legal_name: values.legalName,
    p_contact_phone: normalizedPhone,
    p_district_id: location.districtId,
    p_locality_id: location.localityId,
    p_area: values.area || null,
    p_business_address: values.businessAddress,
    p_business_category: values.businessCategory,
    p_description: values.description,
  });

  if (error) {
    return {
      ok: false,
      failure: failure(
        serverErrorMessage(
          error,
          "We could not save your seller details. Please try again."
        )
      ),
    };
  }

  return { ok: true };
}

export async function submitSellerAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const result = await saveSellerDetails(formData);
  if (!result.ok) return result.failure;

  revalidatePath("/account", "layout");
  revalidatePath("/account/seller");
  revalidatePath("/account/seller/dashboard");
  revalidatePath("/sell");
  redirect("/account/seller?updated=1");
}

export async function updateSellerAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const result = await saveSellerDetails(formData);
  if (!result.ok) return result.failure;

  revalidatePath("/account", "layout");
  revalidatePath("/account/seller");
  revalidatePath("/account/seller/dashboard");
  revalidatePath("/sell");
  redirect("/account/seller?updated=1");
}


export async function setSellerWhatsAppOrderNotificationsAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase } = await requireUser();
  const enabled = formData.get("enabled") === "on";
  const { error } = await supabase.rpc(
    "seller_set_whatsapp_order_notifications",
    { p_enabled: enabled }
  );
  if (error) return failure(databaseMessage(error.code));

  revalidatePath("/account/seller");
  revalidatePath("/account/seller/dashboard");
  return {
    status: "success",
    message: enabled
      ? "WhatsApp order notifications are enabled."
      : "WhatsApp order notifications are turned off.",
  };
}

export async function completeSellerOnboardingAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const photoPath = cleanText(formData.get("photoPath"));
  const consentRaw = cleanText(formData.get("consent"));
  const consent = consentRaw === "true" || consentRaw === "on";

  if (!consent) {
    return failure(
      "Give your permission to store your live photo before submitting.",
      { consent: "Give your permission to store your photo." }
    );
  }

  if (!verificationPhotoPathValid(photoPath, user.id)) {
    return failure(
      "Take your live verification photo before completing your seller profile.",
      { photo: "Take your live verification photo before submitting." }
    );
  }

  const { data, error } = await supabase.rpc("seller_complete_onboarding", {
    p_photo_path: photoPath,
    p_consent: true,
  });

  if (error) {
    return failure(
      serverErrorMessage(
        error,
        "We could not complete your seller profile. Please try again."
      )
    );
  }

  const result = (data ?? {}) as { listings_published?: number };
  const publishedCount =
    typeof result.listings_published === "number"
      ? result.listings_published
      : 0;

  revalidatePath("/account", "layout");
  revalidatePath("/account/seller");
  revalidatePath("/account/seller/dashboard");
  revalidatePath("/account/my-listings");
  revalidatePath("/account/my-listings/new");
  revalidatePath("/sell");
  revalidatePath("/");
  revalidatePath("/products");
  revalidatePath("/categories");

  return {
    status: "success",
    message:
      publishedCount > 0
        ? `Congratulations! Your seller account is approved and your eligible products are now available to buyers. ${publishedCount} ${
            publishedCount === 1 ? "listing was" : "listings were"
          } published automatically.`
        : "Congratulations! Your seller account is approved and your eligible products are now available to buyers.",
  };
}

export async function suggestCategoryAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const name = cleanText(formData.get("name"));
  const sellerDetails = cleanText(formData.get("features"));
  // The database retains its required description column for compatibility.
  // Use the optional seller details when supplied, otherwise a neutral fallback.
  const description =
    sellerDetails.length >= 20
      ? sellerDetails
      : "Contact the seller for more information.";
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
      "Category suggestions are not available right now. Please try again later."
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

type PreparedListingFields = {
  title: string;
  description: string;
  price: number;
  priceUnit: string;
  condition: string;
  area: string;
  features: string[];
  category: MarketplaceCategory;
  subcategory: MarketplaceCategory | null;
  districtId: string;
  localityId: string | null;
};

async function prepareListingFields(
  formData: FormData
): Promise<
  | { ok: true; value: PreparedListingFields }
  | { ok: false; failure: FormState }
> {
  const title = cleanText(formData.get("title"));
  const submittedDescription = cleanText(formData.get("description"));
  // The database requires at least 20 description characters. Older versions
  // of the form did not expose a description field, so provide a safe default
  // rather than blocking sellers who submit the available fields only.
  const description =
    submittedDescription.length >= 20
      ? submittedDescription
      : submittedDescription
        ? `${submittedDescription}. Contact the seller for more information.`
        : `For sale: ${title}. Contact the seller for more information.`;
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
    return {
      ok: false,
      failure: failure(
        "Adding products is not available right now. Please try again later."
      ),
    };
  }
  const directory = await getLocationDirectory();
  if (directory.source !== "database") {
    return {
      ok: false,
      failure: failure(
        "Adding products is not available right now. Please try again later."
      ),
    };
  }

  // Never block a seller because the category selector has no choice.
  // Prefer an explicit valid category, then "Other", then the first active
  // top-level category available in the database.
  let category: MarketplaceCategory | undefined;
  if (categorySlug) {
    category = categories.find(
      (item) => item.slug === categorySlug && item.parentSlug === null
    );
    if (!category) fieldErrors.category = "That category is not available.";
  } else {
    category =
      categories.find(
        (item) => item.slug === "other" && item.parentSlug === null
      ) ?? categories.find((item) => item.parentSlug === null);
  }

  let subcategory: MarketplaceCategory | undefined;
  if (subcategorySlug) {
    subcategory = categories.find(
      (item) =>
        item.slug === subcategorySlug && item.parentSlug === category?.slug
    );
    if (!subcategory) {
      fieldErrors.subcategory =
        "That subcategory is not available for the selected category.";
    }
  }

  // District and town/community are optional. A district is assigned from the
  // active directory when none is selected; a town/community may remain null.
  const match = districtSlug || localitySlug
    ? resolveLocationSelection(directory, districtSlug, localitySlug)
    : directory.districts[0]
      ? {
          found: true as const,
          location: {
            district: directory.districts[0],
            locality: null,
            districtId: directory.districts[0].id,
            localityId: null,
          },
        }
      : { found: false as const, error: "No active district is available." };

  if (!match.found) {
    Object.assign(
      fieldErrors,
      locationFieldErrors(directory, districtSlug, localitySlug, match.error)
    );
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      failure: failure("Please correct the highlighted fields.", fieldErrors),
    };
  }

  if (!priceResult.ok) {
    return {
      ok: false,
      failure: failure("Please correct the highlighted fields.", {
        price: priceResult.error,
      }),
    };
  }
  if (!category || !category.id) {
    return {
      ok: false,
      failure: failure(
        "Product categories are being prepared. Please try again shortly."
      ),
    };
  }
  const resolved = match.found ? match.location : null;
  if (!resolved || !resolved.districtId) {
    return {
      ok: false,
      failure: failure(
        "Location information is temporarily unavailable. Please try again shortly."
      ),
    };
  }

  return {
    ok: true,
    value: {
      title,
      description,
      price: priceResult.value,
      priceUnit,
      condition,
      area,
      features,
      category,
      subcategory: subcategory ?? null,
      districtId: resolved.districtId,
      localityId: resolved.localityId,
    },
  };
}

function parseNewPhotoPaths(
  formData: FormData,
  userId: string
): { ok: true; paths: string[] } | { ok: false; message: string } {
  const paths: string[] = [];
  const seen = new Set<string>();

  for (const value of formData.getAll("newPhotoPaths")) {
    if (typeof value !== "string") continue;
    const path = value.trim();
    if (!path) continue;
    if (!isOwnedListingPhotoPath(path, userId)) {
      return {
        ok: false,
        message:
          "One of the selected photos is not valid for your account. Remove it and try again.",
      };
    }
    if (seen.has(path)) continue;
    seen.add(path);
    paths.push(path);
  }

  if (paths.length > MAX_LISTING_PHOTOS) {
    return {
      ok: false,
      message: `You can add up to ${MAX_LISTING_PHOTOS} photos to a listing.`,
    };
  }
  return { ok: true, paths };
}

function parseRemovedPhotoIds(formData: FormData): string[] {
  const ids = new Set<string>();
  for (const value of formData.getAll("removePhotoId")) {
    if (typeof value !== "string") continue;
    const id = value.trim();
    if (UUID_PATTERN.test(id)) ids.add(id);
  }
  return [...ids];
}

async function removeStorageObjects(
  supabase: SupabaseClient,
  paths: string[]
): Promise<void> {
  if (paths.length === 0) return;
  try {
    await supabase.storage.from(LISTING_PHOTO_BUCKET).remove(paths);
  } catch {
    // Best-effort cleanup: files without metadata are never shown publicly.
  }
}

function revalidateListingPages(options: {
  categorySlug?: string;
  subcategorySlug?: string | null;
  listingSlug?: string;
}) {
  revalidatePath("/");
  revalidatePath("/products");
  revalidatePath("/categories");
  revalidatePath("/account/my-listings");
  revalidatePath("/account/seller/inventory");
  revalidatePath("/account/seller/dashboard");
  revalidatePath("/account", "layout");
  if (options.categorySlug) {
    revalidatePath(`/categories/${options.categorySlug}`);
  }
  if (options.subcategorySlug) {
    revalidatePath(`/categories/${options.subcategorySlug}`);
  }
  if (options.listingSlug) {
    revalidatePath(`/products/${options.listingSlug}`);
    if (!options.listingSlug.startsWith("listing-")) {
      revalidatePath(`/products/listing-${options.listingSlug}`);
    }
  }
}

type ListingPhotoRecord = {
  id: string;
  storage_path: string;
  sort_order: number;
};

export async function createListingAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const prepared = await prepareListingFields(formData);
  if (!prepared.ok) return prepared.failure;
  const value = prepared.value;

  const rawQuantityField = formData.get("quantity");
  let quantity = 1;
  if (rawQuantityField !== null) {
    const quantityRaw = cleanText(rawQuantityField);
    if (!/^\d{1,6}$/.test(quantityRaw)) {
      return failure("Please check the highlighted fields.", {
        quantity: "Enter how many you have, for example 1 or 10.",
      });
    }
    quantity = Number.parseInt(quantityRaw, 10);
    if (quantity < 0 || quantity > 100000) {
      return failure("Please check the highlighted fields.", {
        quantity: "Enter a number between 0 and 100,000.",
      });
    }
  }

  const photoResult = parseNewPhotoPaths(formData, user.id);
  if (!photoResult.ok) {
    return failure(photoResult.message, { photos: photoResult.message });
  }
  const photoPaths = photoResult.paths;

  const { data: sellerRaw, error: sellerError } = await supabase
    .from("seller_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  if (sellerError) {
    return failure(databaseMessage(sellerError.code));
  }
  const seller = (sellerRaw ?? null) as SellerProfile | null;
  if (!seller) {
    return failure("Set up your seller profile before posting a listing.");
  }
  const onboardingStatus = effectiveOnboardingStatus(seller);
  if (isSellerRestricted(onboardingStatus)) {
    return failure(
      "Suspended or revoked seller accounts cannot post listings."
    );
  }
  const hasOnboardingColumns = typeof seller.onboarding_status === "string";
  if (!hasOnboardingColumns && onboardingStatus !== "approved") {
    return failure(
      "Adding products is not available right now. Please try again later."
    );
  }
  const listingStatus =
    onboardingStatus === "approved" ? "published" : "pending_onboarding";

  // Sellers may keep at most 10 non-removed listings at a time.
  // Removing or expiring a listing frees a slot for another product.
  const { count: activeListingCount, error: listingCountError } = await supabase
    .from("listings")
    .select("id", { count: "exact", head: true })
    .eq("seller_id", user.id)
    .neq("status", "removed");

  if (listingCountError) {
    return failure(databaseMessage(listingCountError.code));
  }
  if ((activeListingCount ?? 0) >= 10) {
    return failure(
      "You have reached the limit of 10 active listings. Remove an item you no longer need before posting another one."
    );
  }

  const baseSlug =
    slugifySlug(value.title).slice(0, 60).replace(/-+$/g, "") || "listing";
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

  const { data: inserted, error } = await supabase
    .from("listings")
    .insert({
      slug,
      seller_id: user.id,
      category_id: value.category.id,
      subcategory_id: value.subcategory?.id ?? null,
      title: value.title,
      description: value.description,
      price: value.price,
      price_unit: value.priceUnit || null,
      condition: value.condition,
      district_id: value.districtId,
      locality_id: value.localityId,
      area: value.area || null,
      features: value.features,
      status: listingStatus,
    })
    .select("id")
    .single();

  if (error || !inserted) {
    if (error?.code === "42501") {
      return failure(
        serverErrorMessage(
          error,
          "Your seller account cannot post a listing right now."
        )
      );
    }
    if (error?.code === "23514") {
      return failure(
        serverErrorMessage(
          error,
          "The listing was rejected by a database validation rule. Please try again."
        )
      );
    }
    return failure(databaseMessage(error?.code));
  }

  const listingId = (inserted as { id: string }).id;
  let photoWarning = false;
  if (photoPaths.length > 0) {
    const photoRows = photoPaths.map((path, index) => ({
      listing_id: listingId,
      storage_path: path,
      sort_order: index,
    }));
    const { error: photoError } = await supabase
      .from("listing_photos")
      .insert(photoRows);
    if (photoError) {
      photoWarning = true;
      await removeStorageObjects(supabase, photoPaths);
    }
  }

  let stockWarning = false;
  const { error: stockError } = await supabase.rpc("seller_set_inventory", {
    p_listing_id: listingId,
    p_quantity: quantity,
  });
  if (stockError) stockWarning = true;

  revalidateListingPages({
    categorySlug: value.category.slug,
    subcategorySlug: value.subcategory?.slug ?? null,
  });
  return {
    status: "success",
    message:
      (listingStatus === "published"
        ? "POST SUCCESSFUL! Your item is now published on CITYMarket."
        : "POST SUBMITTED! Your item is saved privately until your seller profile is approved.") +
      (photoWarning ? " Your item was posted, but its pictures could not be attached. Please edit the listing to add them." : "") +
      (stockWarning ? " Please check the item quantity in your inventory." : ""),
    ...(listingStatus === "published"
      ? {
          publicUrl: `https://ctmarket.vercel.app/products/${encodeURIComponent(
            sampleSlugs.has(slug) ? `listing-${slug}` : slug
          )}`,
        }
      : {}),
  };
}

export async function updateListingAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const listingId = cleanText(formData.get("listingId"));

  if (!UUID_PATTERN.test(listingId)) {
    return failure("That listing action is not valid.");
  }

  const prepared = await prepareListingFields(formData);
  if (!prepared.ok) return prepared.failure;
  const value = prepared.value;

  const photoResult = parseNewPhotoPaths(formData, user.id);
  if (!photoResult.ok) {
    return failure(photoResult.message, { photos: photoResult.message });
  }
  const newPaths = photoResult.paths;
  const removedIds = parseRemovedPhotoIds(formData);

  const { data: listingRaw, error: listingError } = await supabase
    .from("listings")
    .select("id, slug, status")
    .eq("id", listingId)
    .eq("seller_id", user.id)
    .maybeSingle();
  if (listingError) {
    return failure(databaseMessage(listingError.code));
  }
  const listing = listingRaw as {
    id: string;
    slug: string;
    status: string;
  } | null;
  if (!listing) {
    return failure("We could not find that listing.");
  }
  if (listing.status === "removed") {
    return failure(
      "This listing was removed by marketplace staff and can no longer be edited."
    );
  }

  const { data: sellerRaw, error: sellerError } = await supabase
    .from("seller_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  if (sellerError) {
    return failure(databaseMessage(sellerError.code));
  }
  const seller = (sellerRaw ?? null) as SellerProfile | null;
  if (!seller) {
    return failure("Set up your seller profile before editing a listing.");
  }
  const onboardingStatus = effectiveOnboardingStatus(seller);
  if (isSellerRestricted(onboardingStatus)) {
    return failure("Suspended or revoked seller accounts cannot edit listings.");
  }
  if (!canManageListings(onboardingStatus)) {
    return failure("Your seller account cannot edit listings right now.");
  }
  if (onboardingStatus === "incomplete" && listing.status !== "pending_onboarding") {
    return failure(
      "Products stay private until your seller profile is complete."
    );
  }

  const existingResult = await supabase
    .from("listing_photos")
    .select("id, storage_path, sort_order")
    .eq("listing_id", listingId);

  let photosTableAvailable = true;
  let existingPhotos: ListingPhotoRecord[] = [];
  if (existingResult.error) {
    if (isMissingRelationError(existingResult.error.code)) {
      photosTableAvailable = false;
    } else {
      return failure(databaseMessage(existingResult.error.code));
    }
  } else {
    existingPhotos = (existingResult.data ?? []) as ListingPhotoRecord[];
  }

  if (!photosTableAvailable && (newPaths.length > 0 || removedIds.length > 0)) {
    return failure(
      "Photo changes are not available right now. Please try again later."
    );
  }

  const removedSet = new Set(removedIds);
  const removedExisting = existingPhotos.filter((photo) =>
    removedSet.has(photo.id)
  );
  const remainingExisting = existingPhotos.filter(
    (photo) => !removedSet.has(photo.id)
  );

  if (remainingExisting.length + newPaths.length > MAX_LISTING_PHOTOS) {
    const message = `A listing can have up to ${MAX_LISTING_PHOTOS} photos. Remove a photo before adding more.`;
    return failure(message, { photos: message });
  }

  const usedOrders = new Set(
    remainingExisting.map((photo) => photo.sort_order)
  );
  const newOrders: number[] = [];
  for (
    let order = 0;
    order < MAX_LISTING_PHOTOS && newOrders.length < newPaths.length;
    order += 1
  ) {
    if (!usedOrders.has(order)) {
      usedOrders.add(order);
      newOrders.push(order);
    }
  }
  if (newOrders.length < newPaths.length) {
    const message = `A listing can have up to ${MAX_LISTING_PHOTOS} photos.`;
    return failure(message, { photos: message });
  }

  const updatePayload: Record<string, unknown> = {
    category_id: value.category.id,
    subcategory_id: value.subcategory?.id ?? null,
    title: value.title,
    description: value.description,
    price: value.price,
    price_unit: value.priceUnit || null,
    condition: value.condition,
    district_id: value.districtId,
    locality_id: value.localityId,
    area: value.area || null,
    features: value.features,
  };
  if (
    onboardingStatus === "approved" &&
    listing.status === "pending_onboarding"
  ) {
    updatePayload.status = "published";
  }

  const { data: updatedRaw, error: updateError } = await supabase
    .from("listings")
    .update(updatePayload)
    .eq("id", listingId)
    .eq("seller_id", user.id)
    .select("id")
    .maybeSingle();

  if (updateError) {
    if (updateError.code === "42501") {
      return failure(
        serverErrorMessage(
          updateError,
          "Your seller account cannot update this listing right now."
        )
      );
    }
    if (updateError.code === "23514") {
      return failure(
        "Choose an active category and a town or community that belongs to the selected district."
      );
    }
    return failure(databaseMessage(updateError.code));
  }
  if (!updatedRaw) {
    return failure(
      "We could not find that listing, or it was removed by marketplace staff."
    );
  }

  let photoProblem = false;
  if (photosTableAvailable && (removedExisting.length > 0 || newPaths.length > 0)) {
    if (removedExisting.length > 0) {
      const { error: deleteError } = await supabase
        .from("listing_photos")
        .delete()
        .eq("listing_id", listingId)
        .in(
          "id",
          removedExisting.map((photo) => photo.id)
        );
      if (deleteError) {
        photoProblem = true;
      } else {
        await removeStorageObjects(
          supabase,
          removedExisting.map((photo) => photo.storage_path)
        );
      }
    }

    if (newPaths.length > 0) {
      const rows = newPaths.map((path, index) => ({
        listing_id: listingId,
        storage_path: path,
        sort_order: newOrders[index],
      }));
      const { error: insertError } = await supabase
        .from("listing_photos")
        .insert(rows);
      if (insertError) {
        photoProblem = true;
        await removeStorageObjects(supabase, newPaths);
      }
    }
  }

  revalidateListingPages({
    categorySlug: value.category.slug,
    subcategorySlug: value.subcategory?.slug ?? null,
    listingSlug: listing.slug,
  });

  if (photoProblem) {
    redirect("/account/my-listings?edited=1&photoError=1");
  }
  redirect("/account/my-listings?edited=1");
}

export async function removeOwnListingAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase } = await requireUser();
  const listingId = cleanText(formData.get("listingId"));

  if (!UUID_PATTERN.test(listingId)) {
    return failure("That product removal request is not valid.");
  }

  const { error } = await supabase.rpc("seller_remove_own_listing", {
    p_listing_id: listingId,
  });
  if (error) {
    return failure(
      serverErrorMessage(
        error,
        "We could not remove this product. Please try again."
      )
    );
  }

  revalidatePath("/account/my-listings");
  revalidatePath("/account/seller/dashboard");
  revalidatePath("/products");
  revalidatePath("/");
  redirect("/account/my-listings?removed=1");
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

  const { data: listingRaw, error: fetchError } = await supabase
    .from("listings")
    .select("id, slug, status")
    .eq("id", listingId)
    .eq("seller_id", user.id)
    .maybeSingle();
  if (fetchError) {
    return failure(databaseMessage(fetchError.code));
  }
  const listing = listingRaw as {
    id: string;
    slug: string;
    status: string;
  } | null;
  if (!listing) {
    return failure("We could not find that listing.");
  }
  if (listing.status === "removed") {
    return failure(
      "This listing was removed by marketplace staff and cannot be changed."
    );
  }

  const { data: sellerRaw, error: sellerError } = await supabase
    .from("seller_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  if (sellerError) {
    return failure(databaseMessage(sellerError.code));
  }
  const seller = (sellerRaw ?? null) as SellerProfile | null;
  if (!seller) {
    return failure("Set up your seller profile before managing listings.");
  }
  const onboardingStatus = effectiveOnboardingStatus(seller);

  if (isSellerRestricted(onboardingStatus)) {
    if (status !== "unpublished") {
      return failure(
        "Suspended or revoked seller accounts can only take listings down."
      );
    }
  } else if (onboardingStatus === "incomplete") {
    return failure(
      "Products stay private until your seller profile is complete."
    );
  } else if (status === "published" && !canManageListings(onboardingStatus)) {
    return failure(
      "Your seller account cannot publish listings right now."
    );
  }

  const { data: updatedRaw, error } = await supabase
    .from("listings")
    .update({ status })
    .eq("id", listingId)
    .eq("seller_id", user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    if (error.code === "42501") {
      return failure(
        serverErrorMessage(
          error,
          "Your seller account cannot change this listing right now."
        )
      );
    }
    return failure(databaseMessage(error.code));
  }
  if (!updatedRaw) {
    return failure(
      "We could not find that listing, or it was removed by marketplace staff."
    );
  }

  revalidateListingPages({ listingSlug: listing.slug });
  redirect(
    `/account/my-listings?${status === "published" ? "published" : "unpublished"}=1`
  );
}
