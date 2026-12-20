"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/account-types";
import {
  ADVERTISEMENT_DEFAULT_DAYS,
  ADVERTISEMENT_IMAGE_BUCKET,
  isOwnedAdvertisementImagePath,
  validateAdvertisementFields,
} from "@/lib/advertisements";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";
import {
  getLocationDirectory,
  getPublicCategories,
  isDatabaseCategories,
  resolveLocationSelection,
} from "@/lib/marketplace";
import { cleanText, isUuid } from "@/lib/validation";

function failure(
  message: string,
  fieldErrors?: Record<string, string>
): FormState {
  return { status: "error", message, fieldErrors };
}

function advertisementErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
  fallback: string
): string {
  if (!error) return fallback;
  const code = error.code;
  if (
    isMissingRelationError(code) ||
    isMissingColumnError(code) ||
    isMissingFunctionError(code)
  ) {
    return "Advertisements are not available right now. Please try again later.";
  }
  if (
    code === "42501" ||
    code === "PGRST301" ||
    code === "22023" ||
    code === "23514" ||
    code === "54000" ||
    code === "P0002"
  ) {
    const message = error.message?.trim();
    if (message && message.length <= 260) return message;
  }
  return fallback;
}

function revalidateAdvertisementPages(adId?: string) {
  revalidatePath("/");
  revalidatePath("/advertisements");
  revalidatePath("/products");
  revalidatePath("/account");
  revalidatePath("/account/my-ads");
  revalidatePath("/account", "layout");
  revalidatePath("/admin/advertisements");
  revalidatePath("/admin");
  if (adId) revalidatePath(`/advertisements/${adId}`);
}

type PreparedAdvertisement = {
  title: string;
  description: string;
  contactPhone: string;
  contactOther: string | null;
  area: string | null;
  categoryId: string;
  subcategoryId: string | null;
  districtId: string;
  localityId: string;
  imagePath: string;
};

async function prepareAdvertisementFields(
  formData: FormData,
  userId: string,
  existing?: { image_path: string }
): Promise<
  | { ok: true; value: PreparedAdvertisement }
  | { ok: false; failure: FormState }
> {
  const title = cleanText(formData.get("title"));
  const description = cleanText(formData.get("description"));
  const contactPhone = cleanText(formData.get("contactPhone"));
  const contactOther = cleanText(formData.get("contactOther"));
  const categorySlug = cleanText(formData.get("category"));
  const subcategorySlug = cleanText(formData.get("subcategory"));
  const districtSlug = cleanText(formData.get("district"));
  const localitySlug = cleanText(formData.get("locality"));
  const area = cleanText(formData.get("area"));
  const submittedImage = cleanText(formData.get("imagePath"));
  const imagePath = submittedImage || existing?.image_path || "";

  const fieldErrors = validateAdvertisementFields({
    title,
    description,
    contactPhone,
    contactOther,
    category: categorySlug,
    district: districtSlug,
    locality: localitySlug,
    area,
    imagePath,
  });

  if (imagePath && !isOwnedAdvertisementImagePath(imagePath, userId)) {
    fieldErrors.image = "That picture is not valid for your account. Add it again.";
  }

  const categories = await getPublicCategories();
  const directory = await getLocationDirectory();
  if (!isDatabaseCategories(categories) || directory.source !== "database") {
    return {
      ok: false,
      failure: failure(
        "Posting advertisements is not available right now. Please try again later."
      ),
    };
  }

  const category = categorySlug
    ? categories.find(
        (item) => item.slug === categorySlug && item.parentSlug === null
      )
    : undefined;
  if (categorySlug && !category) {
    fieldErrors.category = "Choose a valid category.";
  }

  const subcategory = subcategorySlug
    ? categories.find(
        (item) => item.slug === subcategorySlug && item.parentSlug === categorySlug
      )
    : undefined;
  if (subcategorySlug && !subcategory) {
    fieldErrors.subcategory =
      "Choose a sub-category that belongs to the selected category.";
  }

  const match = resolveLocationSelection(
    directory,
    districtSlug,
    localitySlug,
    { requireLocality: true }
  );
  if (!match.found) {
    if (!districtSlug || !directory.districts.some((d) => d.slug === districtSlug)) {
      fieldErrors.district = "Choose a valid district.";
    } else {
      fieldErrors.locality = "Choose a valid town or community in the selected district.";
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      failure: failure("Please check the highlighted fields.", fieldErrors),
    };
  }
  if (!category?.id) {
    return {
      ok: false,
      failure: failure("Please check the highlighted fields.", {
        category: "Choose a valid category.",
      }),
    };
  }
  const resolved = match.found ? match.location : null;
  if (!resolved?.districtId || !resolved?.localityId) {
    return {
      ok: false,
      failure: failure("Please check the highlighted fields.", {
        locality: "Choose a town or community.",
      }),
    };
  }

  return {
    ok: true,
    value: {
      title,
      description,
      contactPhone,
      contactOther: contactOther || null,
      area: area || null,
      categoryId: category.id,
      subcategoryId: subcategory?.id ?? null,
      districtId: resolved.districtId,
      localityId: resolved.localityId,
      imagePath,
    },
  };
}

export async function createAdvertisementAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const prepared = await prepareAdvertisementFields(formData, user.id);
  if (!prepared.ok) return prepared.failure;
  const value = prepared.value;

  const expiresAt = new Date(
    Date.now() + ADVERTISEMENT_DEFAULT_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data, error } = await supabase
    .from("advertisements")
    .insert({
      user_id: user.id,
      category_id: value.categoryId,
      subcategory_id: value.subcategoryId,
      title: value.title,
      description: value.description,
      contact_phone: value.contactPhone,
      contact_other: value.contactOther,
      district_id: value.districtId,
      locality_id: value.localityId,
      area: value.area,
      image_path: value.imagePath,
      status: "published",
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (error || !data) {
    return failure(
      advertisementErrorMessage(
        error,
        "Your advertisement could not be published. Please try again."
      )
    );
  }

  revalidateAdvertisementPages((data as { id: string }).id);
  redirect("/account/my-ads?created=1");
}

export async function updateAdvertisementAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const adId = cleanText(formData.get("adId"));
  if (!isUuid(adId)) return failure("That advertisement could not be found.");

  const { data: existingRaw, error: existingError } = await supabase
    .from("advertisements")
    .select("*")
    .eq("id", adId)
    .maybeSingle();
  if (existingError) {
    return failure(
      advertisementErrorMessage(
        existingError,
        "Your advertisement could not be loaded. Please try again."
      )
    );
  }
  const existing = existingRaw as
    | { id: string; user_id: string; status: string; image_path: string }
    | null;
  if (!existing || existing.user_id !== user.id) {
    return failure("That advertisement could not be found.");
  }
  if (existing.status === "removed") {
    return failure("Removed advertisements cannot be edited.");
  }

  const prepared = await prepareAdvertisementFields(formData, user.id, {
    image_path: existing.image_path,
  });
  if (!prepared.ok) return prepared.failure;
  const value = prepared.value;

  const { error } = await supabase
    .from("advertisements")
    .update({
      category_id: value.categoryId,
      subcategory_id: value.subcategoryId,
      title: value.title,
      description: value.description,
      contact_phone: value.contactPhone,
      contact_other: value.contactOther,
      district_id: value.districtId,
      locality_id: value.localityId,
      area: value.area,
      image_path: value.imagePath,
    })
    .eq("id", adId)
    .eq("user_id", user.id);

  if (error) {
    return failure(
      advertisementErrorMessage(
        error,
        "Your advertisement could not be saved. Please try again."
      )
    );
  }

  if (value.imagePath !== existing.image_path) {
    try {
      await supabase.storage
        .from(ADVERTISEMENT_IMAGE_BUCKET)
        .remove([existing.image_path]);
    } catch {
      // Best-effort cleanup of the replaced flyer.
    }
  }

  revalidateAdvertisementPages(adId);
  redirect("/account/my-ads?edited=1");
}

export async function setAdvertisementStatusAction(
  formData: FormData
): Promise<void> {
  const { supabase, user } = await requireUser();
  const adId = cleanText(formData.get("adId"));
  const action = cleanText(formData.get("action"));
  if (!isUuid(adId) || (action !== "pause" && action !== "resume")) {
    redirect("/account/my-ads?error=invalid");
  }

  const { data: existingRaw, error: existingError } = await supabase
    .from("advertisements")
    .select("id, status, expires_at, paused_by_moderation")
    .eq("id", adId)
    .maybeSingle();
  const existing = existingRaw as
    | {
        id: string;
        status: string;
        expires_at: string;
        paused_by_moderation: boolean | null;
      }
    | null;
  if (existingError || !existing) {
    redirect("/account/my-ads?error=not-found");
  }
  if (existing.status === "removed") {
    redirect("/account/my-ads?error=removed");
  }
  if (action === "resume" && existing.paused_by_moderation) {
    redirect("/account/my-ads?error=moderation-paused");
  }

  if (action === "resume" && new Date(existing.expires_at).getTime() <= Date.now()) {
    redirect("/account/my-ads?error=expired");
  }

  const target = action === "pause" ? "paused" : "published";
  const { data: updated, error } = await supabase
    .from("advertisements")
    .update({ status: target })
    .eq("id", adId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !updated) {
    const token =
      action === "resume" && error?.code === "42501"
        ? "moderation-paused"
        : action === "pause"
          ? "pause"
          : "resume";
    redirect(`/account/my-ads?error=${token}`);
  }

  revalidateAdvertisementPages(adId);
  redirect(
    action === "pause" ? "/account/my-ads?paused=1" : "/account/my-ads?resumed=1"
  );
}

export async function renewAdvertisementAction(formData: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const adId = cleanText(formData.get("adId"));
  const days = Number(cleanText(formData.get("days")));
  if (!isUuid(adId) || ![7, 14, 30].includes(days)) {
    redirect("/account/my-ads?error=invalid");
  }

  const { data: ad, error: adError } = await supabase
    .from("advertisements")
    .select("id, user_id")
    .eq("id", adId)
    .maybeSingle();
  if (adError || !ad || (ad as { user_id: string }).user_id !== user.id) {
    redirect("/account/my-ads?error=not-found");
  }

  const { error } = await supabase.rpc("advertisement_renew", {
    p_ad_id: adId,
    p_days: days,
  });
  if (error) {
    const code = error.code;
    if (code === "54000") redirect("/account/my-ads?error=limit");
    if (code === "42501" || code === "PGRST301") {
      redirect("/account/my-ads?error=removed");
    }
    if (
      isMissingFunctionError(code) ||
      isMissingRelationError(code) ||
      isMissingColumnError(code)
    ) {
      redirect("/account/my-ads?error=migration");
    }
    redirect("/account/my-ads?error=renew");
  }

  revalidateAdvertisementPages(adId);
  redirect("/account/my-ads?renewed=1");
}

export async function deleteAdvertisementAction(formData: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const adId = cleanText(formData.get("adId"));
  if (!isUuid(adId)) redirect("/account/my-ads?error=invalid");

  const { data: existingRaw } = await supabase
    .from("advertisements")
    .select("id, user_id, image_path")
    .eq("id", adId)
    .maybeSingle();
  const existing = existingRaw as
    | { id: string; user_id: string; image_path: string }
    | null;
  if (!existing || existing.user_id !== user.id) {
    redirect("/account/my-ads?error=not-found");
  }

  const { data: deleted, error } = await supabase
    .from("advertisements")
    .delete()
    .eq("id", adId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();
  if (error || !deleted) {
    redirect("/account/my-ads?error=delete");
  }

  try {
    await supabase.storage
      .from(ADVERTISEMENT_IMAGE_BUCKET)
      .remove([existing.image_path]);
  } catch {
    // Best-effort cleanup of the flyer image.
  }

  revalidateAdvertisementPages(adId);
  redirect("/account/my-ads?deleted=1");
}
