"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFounder } from "@/lib/founder";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SELLER_DECISIONS = ["verified", "rejected", "suspended"] as const;
const ASSIGNABLE_ROLES = ["admin", "staff", "support"] as const;
const SELLER_STATUSES = ["pending", "verified", "rejected", "suspended"];

function errorToken(code: string | undefined): string {
  switch (code) {
    case "42501":
      return "unauthorised";
    case "22023":
      return "invalid";
    case "P0002":
      return "not-found";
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
