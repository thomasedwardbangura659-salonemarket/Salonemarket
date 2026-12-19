import { cache } from "react";
import { getSessionUser } from "@/lib/auth";

export type SessionFavourites = {
  authenticated: boolean;
  listingIds: string[];
};

export const getSessionFavourites = cache(
  async (): Promise<SessionFavourites> => {
    const { supabase, user } = await getSessionUser();
    if (!supabase || !user) return { authenticated: false, listingIds: [] };

    try {
      const { data, error } = await supabase
        .from("favourites")
        .select("listing_id")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error || !data) return { authenticated: true, listingIds: [] };

      return {
        authenticated: true,
        listingIds: (data as { listing_id: string }[]).map(
          (row) => row.listing_id
        ),
      };
    } catch {
      return { authenticated: true, listingIds: [] };
    }
  }
);
