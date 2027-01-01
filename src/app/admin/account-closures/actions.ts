"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFounderAccess } from "@/lib/admin-permissions";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function reviewAccountClosureRequestAction(
  formData: FormData
): Promise<void> {
  const requestId = String(formData.get("requestId") ?? "").trim();
  const decision = String(formData.get("decision") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();

  if (
    !UUID_PATTERN.test(requestId) ||
    !["approved", "rejected"].includes(decision) ||
    note.length > 500
  ) {
    redirect("/admin/account-closures?error=invalid");
  }

  const { supabase } = await requireFounderAccess();
  const { error } = await supabase.rpc(
    "admin_review_account_closure_request",
    {
      p_request_id: requestId,
      p_decision: decision,
      p_note: note || null,
    }
  );

  if (error) {
    if (error.code === "42501") {
      redirect("/admin/account-closures?error=unauthorised");
    }
    if (error.code === "P0002") {
      redirect("/admin/account-closures?error=not-found");
    }
    if (error.code === "42883" || error.code === "PGRST202") {
      redirect("/admin/account-closures?error=migration");
    }
    redirect("/admin/account-closures?error=unknown");
  }

  revalidatePath("/admin/account-closures");
  revalidatePath("/account/profile");
  redirect(`/admin/account-closures?reviewed=${decision}`);
}
