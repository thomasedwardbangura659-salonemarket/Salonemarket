"use server";

import { getSessionUser } from "@/lib/auth";

export type SupportAnnouncementClaim = {
  show: boolean;
  slot?: "morning" | "evening";
};

type ClaimRecord = {
  show?: unknown;
  slot?: unknown;
};

export async function claimSupportAnnouncementAction(): Promise<SupportAnnouncementClaim> {
  const { supabase, user } = await getSessionUser();
  if (!supabase || !user) return { show: false };

  try {
    const { data, error } = await supabase.rpc("claim_support_announcement");
    if (error || !data) return { show: false };

    const record = (Array.isArray(data) ? data[0] : data) as
      | ClaimRecord
      | null;
    if (!record || record.show !== true) return { show: false };

    const slot =
      record.slot === "evening"
        ? "evening"
        : record.slot === "morning"
          ? "morning"
          : undefined;

    return slot ? { show: true, slot } : { show: true };
  } catch {
    return { show: false };
  }
}
