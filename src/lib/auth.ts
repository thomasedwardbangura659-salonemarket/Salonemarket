import type { User } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createSupabaseServerClient } from "./supabase/server";
import { hasAcceptedCurrentPolicies } from "./policy-check";

export const getSessionUser = cache(async (): Promise<{
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  user: User | null;
}> => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, user: null };

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  return { supabase, user: error ? null : user };
});

export async function requireUser() {
  const { supabase, user } = await getSessionUser();
  if (!supabase) redirect("/login?setup=1");
  if (!user) redirect("/login?next=/account");
  const policyCheck = await hasAcceptedCurrentPolicies(supabase, user.id);
  if (policyCheck.backendAvailable && !policyCheck.accepted) {
    redirect("/accept-policies?next=/account");
  }
  return { supabase, user };
}
