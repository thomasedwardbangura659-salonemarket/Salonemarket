import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseCookieOptions, getSupabaseEnv } from "./config";

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const env = getSupabaseEnv();
  if (!env) return null;
  if (!browserClient) {
    browserClient = createBrowserClient(env.url, env.key, {
      cookieOptions: getSupabaseCookieOptions(),
    });
  }
  return browserClient;
}

export async function signOutClient(supabase: SupabaseClient): Promise<void> {
  try {
    const { error } = await supabase.auth.signOut();
    if (!error) return;
  } catch {
    // Fall through to clearing the local session.
  }
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // The caller refreshes afterwards so the UI reflects the real session.
  }
}
