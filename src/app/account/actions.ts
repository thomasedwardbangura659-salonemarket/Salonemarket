"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  cleanText,
  isValidPhone,
  validateFullName,
  validateSellerFields,
} from "@/lib/validation";

function failure(
  message: string,
  fieldErrors?: Record<string, string>
): FormState {
  return { status: "error", message, fieldErrors };
}

function databaseMessage(code: string | undefined): string {
  if (code === "42P01") {
    return "The account database tables are not available yet. Apply the SQL migrations in supabase/migrations.";
  }
  if (code === "42501" || code === "PGRST301") {
    return "You do not have permission to make this change.";
  }
  return "We could not save your changes. Please try again.";
}

export async function updateProfileAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();

  const fullName = cleanText(formData.get("fullName"));
  const phone = cleanText(formData.get("phone"));

  const fieldErrors: Record<string, string> = {};
  const nameError = validateFullName(fullName);
  if (nameError) fieldErrors.fullName = nameError;
  if (phone && !isValidPhone(phone)) {
    fieldErrors.phone = "Enter a valid phone number, for example +232 76 123 456.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return failure("Please correct the highlighted fields.", fieldErrors);
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ full_name: fullName, phone: phone || null })
    .eq("id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return failure(databaseMessage(error.code));
  }

  if (!data) {
    const { error: insertError } = await supabase.from("profiles").insert({
      id: user.id,
      full_name: fullName,
      email: user.email ?? "",
      phone: phone || null,
    });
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
    city: cleanText(formData.get("city")),
    area: cleanText(formData.get("area")),
    description: cleanText(formData.get("description")),
    businessAddress: cleanText(formData.get("businessAddress")),
  };
}

export async function submitSellerAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const values = sellerValuesFromForm(formData);
  const fieldErrors = validateSellerFields(values);

  if (Object.keys(fieldErrors).length > 0) {
    return failure("Please correct the highlighted fields.", fieldErrors);
  }

  const { error } = await supabase.from("seller_profiles").insert({
    user_id: user.id,
    seller_type: values.sellerType,
    store_name: values.storeName,
    contact_phone: values.contactPhone,
    city: values.city,
    area: values.area || null,
    description: values.description,
    business_address:
      values.sellerType === "business" ? values.businessAddress : null,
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
  const values = sellerValuesFromForm(formData);
  const fieldErrors = validateSellerFields(values);

  if (Object.keys(fieldErrors).length > 0) {
    return failure("Please correct the highlighted fields.", fieldErrors);
  }

  const { data, error } = await supabase
    .from("seller_profiles")
    .update({
      seller_type: values.sellerType,
      store_name: values.storeName,
      contact_phone: values.contactPhone,
      city: values.city,
      area: values.area || null,
      description: values.description,
      business_address:
        values.sellerType === "business" ? values.businessAddress : null,
    })
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return failure(databaseMessage(error.code));
  }
  if (!data) {
    return failure("We could not find your seller profile. Please submit it again.");
  }

  revalidatePath("/account", "layout");
  revalidatePath("/sell");
  redirect("/account/seller?updated=1");
}
