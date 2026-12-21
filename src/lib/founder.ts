import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "./auth";
import { getAdminAccess, type AdminAccess } from "./admin-permissions";

function founderRpcUnavailable(error: { code?: string } | null): boolean {
  // Before the founder migration is applied the RPC does not exist. Treat that
  // as "not a founder" so the public site keeps working unchanged.
  return (
    error?.code === "PGRST202" ||
    error?.code === "42883" ||
    error?.code === "42P01"
  );
}

export const getFounderState = cache(async () => {
  const { supabase, user } = await getSessionUser();

  if (!supabase || !user) {
    return { supabase, user, isFounder: false, available: Boolean(supabase) };
  }

  const { data, error } = await supabase.rpc("is_founder");

  return {
    supabase,
    user,
    isFounder: !error && data === true,
    available: !founderRpcUnavailable(error),
  };
});

export async function requireFounder() {
  const access = await getAdminAccess();

  if (!access.supabase || !access.available) notFound();
  if (!access.user) redirect("/login?next=/admin");
  if (!access.isFounder) notFound();

  return { supabase: access.supabase, user: access.user };
}

// Private founder portal guard: never redirects to a login page and never
// reveals whether the route exists. Anonymous visitors, buyers, sellers and
// staff all receive the same generic 404 response. The founder role is read
// from the database on every request through public.is_founder().
export async function requireFounderPortal(): Promise<
  AdminAccess & {
    supabase: NonNullable<AdminAccess["supabase"]>;
    user: NonNullable<AdminAccess["user"]>;
  }
> {
  const access = await getAdminAccess();

  if (
    !access.supabase ||
    !access.available ||
    !access.user ||
    !access.isFounder
  ) {
    notFound();
  }

  return access as AdminAccess & {
    supabase: NonNullable<AdminAccess["supabase"]>;
    user: NonNullable<AdminAccess["user"]>;
  };
}
