"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  getSupabaseBrowserClient,
  signOutClient,
} from "@/lib/supabase/client";

export default function SignOutButton({
  className = "",
  onSignedOut,
}: {
  className?: string;
  onSignedOut?: () => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleSignOut() {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || pending) return;

    setPending(true);
    await signOutClient(supabase);
    onSignedOut?.();
    router.replace("/");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={pending}
      className={className}
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}
