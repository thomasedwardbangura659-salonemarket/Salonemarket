import {
  advertisementImagePublicUrl,
  type AdvertisementRecord,
} from "@/lib/advertisements";
import { isMissingRelationError, sanitizeSearchTerm } from "@/lib/db-errors";
import {
  formatDirectoryLocation,
  getLocationDirectory,
  getPublicCategories,
  type LocationDirectory,
  type MarketplaceCategory,
} from "@/lib/marketplace";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AdvertisementView = AdvertisementRecord & {
  imageUrl: string | null;
  categoryName: string;
  subcategoryName: string | null;
  locationLabel: string;
};

export const ADVERTISEMENTS_PAGE_SIZE = 24;

function decorate(
  rows: AdvertisementRecord[],
  categories: MarketplaceCategory[],
  directory: LocationDirectory
): AdvertisementView[] {
  const categoryById = new Map(
    categories
      .filter((item) => item.id)
      .map((item) => [item.id as string, item])
  );
  return rows.map((row) => ({
    ...row,
    imageUrl: advertisementImagePublicUrl(row.image_path),
    categoryName: categoryById.get(row.category_id)?.name ?? "Advertisement",
    subcategoryName: row.subcategory_id
      ? (categoryById.get(row.subcategory_id)?.name ?? null)
      : null,
    locationLabel: formatDirectoryLocation(
      directory,
      row.district_id,
      row.locality_id,
      "Sierra Leone"
    ),
  }));
}

export async function getPublicAdvertisements(options?: {
  q?: string;
  categorySlug?: string;
  limit?: number;
  page?: number;
}): Promise<{
  items: AdvertisementView[];
  total: number;
  unavailable: boolean;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { items: [], total: 0, unavailable: true };

  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);

  const limit = Math.min(Math.max(options?.limit ?? ADVERTISEMENTS_PAGE_SIZE, 1), 48);
  const page = Math.max(options?.page ?? 1, 1);
  const from = (page - 1) * limit;
  const q = sanitizeSearchTerm(options?.q ?? "", 80);

  let query = supabase
    .from("advertisements")
    .select("*", { count: "exact" })
    .eq("status", "published")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .range(from, from + limit - 1);

  if (options?.categorySlug) {
    const top = categories.find(
      (item) => item.slug === options.categorySlug && item.parentSlug === null
    );
    if (!top?.id) {
      return { items: [], total: 0, unavailable: false };
    }
    query = query.eq("category_id", top.id);
  }
  if (q) {
    query = query.or(
      `title.ilike.%${q}%,description.ilike.%${q}%,area.ilike.%${q}%,contact_other.ilike.%${q}%`
    );
  }

  const { data, error, count } = await query;
  if (error) {
    return {
      items: [],
      total: 0,
      unavailable: isMissingRelationError(error.code),
    };
  }
  return {
    items: decorate((data ?? []) as AdvertisementRecord[], categories, directory),
    total: count ?? 0,
    unavailable: false,
  };
}

export async function getPublicAdvertisementById(
  id: string
): Promise<AdvertisementView | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("advertisements")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;

  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);
  const [view] = decorate(
    [data as AdvertisementRecord],
    categories,
    directory
  );
  return view ?? null;
}

export async function getMyAdvertisements(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  userId: string
): Promise<{
  items: AdvertisementView[];
  unavailable: boolean;
}> {
  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);
  const { data, error } = await supabase
    .from("advertisements")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) {
    return {
      items: [],
      unavailable: isMissingRelationError(error.code),
    };
  }
  return {
    items: decorate(
      (data ?? []) as AdvertisementRecord[],
      categories,
      directory
    ),
    unavailable: false,
  };
}
