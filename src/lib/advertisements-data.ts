import type { SupabaseClient } from "@supabase/supabase-js";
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
import { resolveRotationSeed, rotateEntries } from "@/lib/rotation";
import {
  createSupabasePublicClient,
  createSupabaseServerClient,
} from "@/lib/supabase/server";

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
    categoryName: row.category_id ? (categoryById.get(row.category_id)?.name ?? "Advertisement") : "Advertisement",
    subcategoryName: row.subcategory_id
      ? (categoryById.get(row.subcategory_id)?.name ?? null)
      : null,
    locationLabel: row.district_id && row.locality_id
      ? formatDirectoryLocation(directory, row.district_id, row.locality_id, "Sierra Leone")
      : "Sierra Leone",
  }));
}

type AdvertisementKeyRow = {
  id: string;
  user_id: string;
};

const ADVERTISEMENT_KEY_BATCH_SIZE = 500;
const ADVERTISEMENT_KEY_MAX_BATCHES = 100;

async function fetchAdvertisementKeys(
  supabase: SupabaseClient,
  filters: { categoryId: string | null; q: string; nowIso: string }
): Promise<{
  keys: AdvertisementKeyRow[];
  error: { code?: string } | null;
}> {
  const keys: AdvertisementKeyRow[] = [];
  for (let batch = 0; batch < ADVERTISEMENT_KEY_MAX_BATCHES; batch += 1) {
    const from = batch * ADVERTISEMENT_KEY_BATCH_SIZE;
    let query = supabase
      .from("advertisements")
      .select("id, user_id")
      .eq("status", "published")
      .gt("expires_at", filters.nowIso)
      .order("id", { ascending: true })
      .range(from, from + ADVERTISEMENT_KEY_BATCH_SIZE - 1);
    if (filters.categoryId) {
      query = query.eq("category_id", filters.categoryId);
    }
    if (filters.q) {
      query = query.or(
        `title.ilike.%${filters.q}%,description.ilike.%${filters.q}%,area.ilike.%${filters.q}%,contact_other.ilike.%${filters.q}%`
      );
    }
    const { data, error } = await query;
    if (error) return { keys: [], error };
    const rows = (data ?? []) as AdvertisementKeyRow[];
    keys.push(...rows);
    if (rows.length < ADVERTISEMENT_KEY_BATCH_SIZE) break;
  }
  return { keys, error: null };
}

export async function getPublicAdvertisements(options?: {
  q?: string;
  categorySlug?: string;
  limit?: number;
  page?: number;
  rotationSeed?: string;
}): Promise<{
  items: AdvertisementView[];
  total: number;
  unavailable: boolean;
}> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) return { items: [], total: 0, unavailable: true };

  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);

  const limit = Math.min(Math.max(options?.limit ?? ADVERTISEMENTS_PAGE_SIZE, 1), 48);
  const page = Math.max(options?.page ?? 1, 1);
  const from = (page - 1) * limit;
  const q = sanitizeSearchTerm(options?.q ?? "", 80);

  let categoryId: string | null = null;
  if (options?.categorySlug) {
    const top = categories.find(
      (item) => item.slug === options.categorySlug && item.parentSlug === null
    );
    if (!top?.id) {
      return { items: [], total: 0, unavailable: false };
    }
    categoryId = top.id;
  }

  try {
    const keyResult = await fetchAdvertisementKeys(supabase, {
      categoryId,
      q,
      nowIso: new Date().toISOString(),
    });
    if (keyResult.error) {
      return {
        items: [],
        total: 0,
        unavailable: isMissingRelationError(keyResult.error.code),
      };
    }

    const seed = resolveRotationSeed(options?.rotationSeed);
    const rankedIds = rotateEntries(
      keyResult.keys.map((row) => ({ key: row.id, seller: row.user_id })),
      { seed, collection: "advertisements" }
    ).map((entry) => entry.key);
    const total = rankedIds.length;
    const pageIds = rankedIds.slice(from, from + limit);
    if (pageIds.length === 0) {
      return { items: [], total, unavailable: false };
    }

    const { data, error } = await supabase
      .from("advertisements")
      .select("*")
      .in("id", pageIds);
    if (error || !data) {
      return {
        items: [],
        total: 0,
        unavailable: isMissingRelationError(error?.code),
      };
    }

    const byId = new Map(
      (data as AdvertisementRecord[]).map((row) => [row.id, row])
    );
    const ordered = pageIds
      .map((id) => byId.get(id))
      .filter((row): row is AdvertisementRecord => Boolean(row));

    return {
      items: decorate(ordered, categories, directory),
      total,
      unavailable: false,
    };
  } catch {
    return { items: [], total: 0, unavailable: true };
  }
}

export async function getPublicAdvertisementById(
  id: string
): Promise<AdvertisementView | null> {
  const supabase = await createSupabasePublicClient();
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
