import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "./auth";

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
  const state = await getFounderState();

  if (!state.supabase || !state.available) notFound();
  if (!state.user) redirect("/login?next=/admin");
  if (!state.isFounder) notFound();

  return { supabase: state.supabase, user: state.user };
}
