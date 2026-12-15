"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { products as sampleProducts } from "@/data/catalog";
import type { FormState } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingRelationError,
} from "@/lib/db-errors";
import {
  LISTING_PHOTO_BUCKET,
  MAX_LISTING_PHOTOS,
  isOwnedListingPhotoPath,
} from "@/lib/listing-photos";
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
  if (isMissingRelationError(code)) {
    return "The marketplace database tables are not available yet. Apply the SQL migrations in supabase/migrations.";
  }
  if (isMissingColumnError(code)) {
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
  localityId: string;
};

async function prepareListingFields(
  formData: FormData
): Promise<
  | { ok: true; value: PreparedListingFields }
  | { ok: false; failure: FormState }
> {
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
    return {
      ok: false,
      failure: failure(
        "Listing creation needs the marketplace database migrations. Apply the SQL migrations in supabase/migrations first."
      ),
    };
  }
  const directory = await getLocationDirectory();
  if (directory.source !== "database") {
    return {
      ok: false,
      failure: failure(
        "Listing creation needs the location database migration. Apply supabase/migrations/20261214120000_locations.sql first."
      ),
    };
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
      failure: failure("Please correct the highlighted fields.", {
        category: "Choose a valid category.",
      }),
    };
  }
  const resolved = match.found ? match.location : null;
  if (!resolved || !resolved.districtId || !resolved.localityId) {
    return {
      ok: false,
      failure: failure("Please correct the highlighted fields.", {
        locality: "Choose a town or community.",
      }),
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

  const photoResult = parseNewPhotoPaths(formData, user.id);
  if (!photoResult.ok) {
    return failure(photoResult.message, { photos: photoResult.message });
  }
  const photoPaths = photoResult.paths;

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
      status: "published",
    })
    .select("id")
    .single();

  if (error || !inserted) {
    if (error?.code === "42501") {
      return failure(
        "Your seller profile must be verified before you can post a listing."
      );
    }
    if (error?.code === "23514") {
      return failure(
        "Choose an active category and a town or community that belongs to the selected district."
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

  revalidateListingPages({
    categorySlug: value.category.slug,
    subcategorySlug: value.subcategory?.slug ?? null,
  });
  redirect(
    photoWarning
      ? "/account/my-listings?created=1&photoError=1"
      : "/account/my-listings?created=1"
  );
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
      "Your seller profile must be verified before you can update a listing."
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
      "Photo management needs the latest database migration. Apply supabase/migrations/20261215120000_listing_photos_and_moderation.sql first."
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

  const { data: updatedRaw, error: updateError } = await supabase
    .from("listings")
    .update({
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
    })
    .eq("id", listingId)
    .eq("seller_id", user.id)
    .select("id")
    .maybeSingle();

  if (updateError) {
    if (updateError.code === "42501") {
      return failure(
        "Your seller profile must be verified before you can update a listing."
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

  const { data: updatedRaw, error } = await supabase
    .from("listings")
    .update({ status })
    .eq("id", listingId)
    .eq("seller_id", user.id)
    .select("id")
    .maybeSingle();
  if (error) {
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
