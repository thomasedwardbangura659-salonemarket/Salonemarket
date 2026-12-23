import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  allCategories,
  categoryName,
  filterProductList,
  getCategory,
  getProduct,
  products as sampleProducts,
  type Category,
  type Product,
  type ProductCondition,
  type ProductImageKind,
  type SortOption,
} from "@/data/catalog";
import {
  resolveCityLocation,
  staticDistricts,
  type LocalityKind,
  type Province,
} from "@/data/locations";
import {
  isMissingColumnError,
  isMissingRelationError,
  sanitizeSearchTerm,
} from "@/lib/db-errors";
import { sampleProductPhoto } from "@/data/sample-photos";
import {
  MAX_LISTING_PHOTOS,
  listingPhotoPublicUrl,
} from "@/lib/listing-photos";
import {
  resolveRotationSeed,
  rotateEntries,
  type RotationEntry,
} from "@/lib/rotation";
import { createSupabasePublicClient } from "@/lib/supabase/server";

export type MarketplaceCategory = {
  id: string | null;
  slug: string;
  name: string;
  description: string;
  tagline: string;
  parentSlug: string | null;
  sortOrder: number;
  isActive: boolean;
};

export type MarketplaceLocality = {
  id: string | null;
  slug: string;
  name: string;
  kind: LocalityKind;
  aliases: string[];
  isActive: boolean;
};

export type MarketplaceDistrict = {
  id: string | null;
  slug: string;
  name: string;
  province: Province;
  capital: string;
  sortOrder: number;
  isActive: boolean;
  localities: MarketplaceLocality[];
};

export type LocationDirectory = {
  districts: MarketplaceDistrict[];
  source: "database" | "static";
};

type CategoryRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  tagline: string | null;
  parent_id: string | null;
  sort_order: number | null;
  is_active: boolean;
};

type DistrictRow = {
  id: string;
  slug: string;
  name: string;
  province: Province;
  capital: string | null;
  sort_order: number | null;
  is_active: boolean;
};

type LocalityRow = {
  id: string;
  district_id: string;
  slug: string;
  name: string;
  kind: LocalityKind;
  aliases: string[] | null;
  is_active: boolean;
};

type ListingRow = {
  id: string;
  slug: string;
  seller_id: string;
  category_id: string;
  subcategory_id: string | null;
  title: string;
  description: string;
  price: number | string;
  price_unit: string | null;
  condition: string;
  district_id: string;
  locality_id: string | null;
  area: string | null;
  features: string[] | null;
  status: string;
  seller_name: string | null;
  seller_type: string | null;
  created_at: string;
};

const CONDITION_VALUES: ProductCondition[] = [
  "New",
  "Used",
  "Refurbished",
  "Service",
  "Job",
];

function compareByOrder(
  a: { sortOrder: number; name: string },
  b: { sortOrder: number; name: string }
): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.name.localeCompare(b.name);
}

function staticCategories(): MarketplaceCategory[] {
  const topLevel = allCategories
    .filter((category) => !category.parentSlug)
    .map((category, index) => toStaticCategory(category, index + 1));
  const result: MarketplaceCategory[] = [];
  for (const parent of topLevel) {
    result.push(parent);
    const children = allCategories
      .filter((category) => category.parentSlug === parent.slug)
      .map((category, index) => toStaticCategory(category, index + 1))
      .sort(compareByOrder);
    result.push(...children);
  }
  return result;
}

function toStaticCategory(
  category: Category,
  sortOrder: number
): MarketplaceCategory {
  return {
    id: null,
    slug: category.slug,
    name: category.name,
    description: category.description,
    tagline: category.tagline,
    parentSlug: category.parentSlug ?? null,
    sortOrder,
    isActive: true,
  };
}

export const getPublicCategories = cache(
  async (): Promise<MarketplaceCategory[]> => {
    const supabase = await createSupabasePublicClient();
    if (!supabase) return staticCategories();

    const { data, error } = await supabase
      .from("categories")
      .select(
        "id, slug, name, description, tagline, parent_id, sort_order, is_active"
      )
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });

    if (error || !data || data.length === 0) return staticCategories();

    const rows = data as CategoryRow[];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const topLevel = rows
      .filter((row) => row.parent_id === null && row.is_active)
      .map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description ?? "",
        tagline: row.tagline ?? "",
        parentSlug: null as string | null,
        sortOrder: row.sort_order ?? 0,
        isActive: row.is_active,
      }))
      .sort(compareByOrder);

    const result: MarketplaceCategory[] = [];
    for (const parent of topLevel) {
      result.push(parent);
      const children = rows
        .filter((row) => row.parent_id === parent.id && row.is_active)
        .map((row) => ({
          id: row.id,
          slug: row.slug,
          name: row.name,
          description: row.description ?? "",
          tagline: row.tagline ?? "",
          parentSlug: parent.slug,
          sortOrder: row.sort_order ?? 0,
          isActive: row.is_active,
        }))
        .filter((child) => {
          const source = byId.get(child.id ?? "");
          return Boolean(source);
        })
        .sort(compareByOrder);
      result.push(...children);
    }

    return result.length > 0 ? result : staticCategories();
  }
);

function staticLocationDirectory(): LocationDirectory {
  return {
    source: "static",
    districts: staticDistricts.map((district) => ({
      id: null,
      slug: district.slug,
      name: district.name,
      province: district.province,
      capital: district.capital,
      sortOrder: district.sortOrder,
      isActive: true,
      localities: district.localities.map((locality) => ({
        id: null,
        slug: locality.slug,
        name: locality.name,
        kind: locality.kind,
        aliases: locality.aliases,
        isActive: true,
      })),
    })),
  };
}

export const getLocationDirectory = cache(
  async (): Promise<LocationDirectory> => {
    const supabase = await createSupabasePublicClient();
    if (!supabase) return staticLocationDirectory();

    const [districtResult, localityResult] = await Promise.all([
      supabase
        .from("districts")
        .select("id, slug, name, province, capital, sort_order, is_active")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("localities")
        .select("id, district_id, slug, name, kind, aliases, is_active")
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

    if (
      districtResult.error ||
      localityResult.error ||
      !districtResult.data ||
      districtResult.data.length === 0
    ) {
      return staticLocationDirectory();
    }

    const localityRows = (localityResult.data ?? []) as LocalityRow[];
    const localitiesByDistrict = new Map<string, MarketplaceLocality[]>();
    for (const row of localityRows) {
      const list = localitiesByDistrict.get(row.district_id) ?? [];
      list.push({
        id: row.id,
        slug: row.slug,
        name: row.name,
        kind: row.kind,
        aliases: row.aliases ?? [],
        isActive: row.is_active,
      });
      localitiesByDistrict.set(row.district_id, list);
    }
    for (const list of localitiesByDistrict.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }

    const districts = ((districtResult.data ?? []) as DistrictRow[])
      .map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        province: row.province,
        capital: row.capital ?? "",
        sortOrder: row.sort_order ?? 0,
        isActive: row.is_active,
        localities: localitiesByDistrict.get(row.id) ?? [],
      }))
      .sort(compareByOrder);

    return { source: "database", districts };
  }
);

export function isDatabaseCategories(categories: MarketplaceCategory[]): boolean {
  return categories.some((category) => category.id !== null);
}

export function findCategoryBySlug(
  categories: MarketplaceCategory[],
  slug: string
): MarketplaceCategory | undefined {
  return categories.find((category) => category.slug === slug);
}

export function topLevelCategories(
  categories: MarketplaceCategory[]
): MarketplaceCategory[] {
  return categories.filter((category) => category.parentSlug === null);
}

export function childrenOfCategory(
  categories: MarketplaceCategory[],
  parentSlug: string
): MarketplaceCategory[] {
  return categories.filter((category) => category.parentSlug === parentSlug);
}

export function categorySubtreeSlugs(
  categories: MarketplaceCategory[],
  slug: string
): string[] | null {
  const category = findCategoryBySlug(categories, slug);
  if (!category) return null;
  if (category.parentSlug) return [category.slug];
  return [
    category.slug,
    ...childrenOfCategory(categories, category.slug).map((item) => item.slug),
  ];
}

export function countProductsForCategory(
  list: Product[],
  category: MarketplaceCategory,
  categories: MarketplaceCategory[]
): number {
  const slugs = new Set<string>([category.slug]);
  if (!category.parentSlug) {
    for (const child of childrenOfCategory(categories, category.slug)) {
      slugs.add(child.slug);
    }
  }
  return list.filter(
    (product) =>
      slugs.has(product.category) ||
      (product.subcategory ? slugs.has(product.subcategory) : false)
  ).length;
}

export type ResolvedLocation = {
  district: MarketplaceDistrict;
  locality: MarketplaceLocality | null;
  districtId: string | null;
  localityId: string | null;
};

export type LocationMatch =
  | { found: true; location: ResolvedLocation | null }
  | { found: false; error: string };

export function resolveLocationSelection(
  directory: LocationDirectory,
  districtSlug: string,
  localitySlug: string,
  options: { requireLocality?: boolean } = {}
): LocationMatch {
  const districtKey = districtSlug.trim();
  const localityKey = localitySlug.trim();

  if (!districtKey) {
    if (localityKey) {
      return {
        found: false,
        error: "Choose a district before choosing a town or community.",
      };
    }
    return { found: true, location: null };
  }

  const district = directory.districts.find((item) => item.slug === districtKey);
  if (!district) {
    return { found: false, error: "Choose a valid district in Sierra Leone." };
  }

  if (!localityKey) {
    if (options.requireLocality) {
      return {
        found: false,
        error: `Choose a town, city or community in ${district.name}.`,
      };
    }
    return {
      found: true,
      location: {
        district,
        locality: null,
        districtId: district.id,
        localityId: null,
      },
    };
  }

  const locality = district.localities.find((item) => item.slug === localityKey);
  if (!locality) {
    return {
      found: false,
      error: `Choose a town or community that belongs to ${district.name}.`,
    };
  }

  return {
    found: true,
    location: {
      district,
      locality,
      districtId: district.id,
      localityId: locality.id,
    },
  };
}

export function formatDirectoryLocation(
  directory: LocationDirectory,
  districtId: string | null | undefined,
  localityId: string | null | undefined,
  fallback: string | null = ""
): string {
  if (districtId) {
    const district = directory.districts.find((item) => item.id === districtId);
    if (district) {
      const locality = localityId
        ? district.localities.find((item) => item.id === localityId)
        : undefined;
      return locality
        ? `${locality.name}, ${district.name}`
        : district.name;
    }
  }
  return fallback ?? "";
}

export function directorySlugsForIds(
  directory: LocationDirectory,
  districtId: string | null | undefined,
  localityId: string | null | undefined
): { district: string; locality: string } {
  if (!districtId) return { district: "", locality: "" };
  const district = directory.districts.find((item) => item.id === districtId);
  if (!district) return { district: "", locality: "" };
  const locality = localityId
    ? district.localities.find((item) => item.id === localityId)
    : undefined;
  return { district: district.slug, locality: locality?.slug ?? "" };
}

export function slugsForLegacyCity(
  directory: LocationDirectory,
  city: string | null | undefined
): { district: string; locality: string } {
  const resolved = resolveCityLocation(city ?? "");
  if (!resolved) return { district: "", locality: "" };
  const district = directory.districts.find(
    (item) => item.slug === resolved.districtSlug
  );
  if (!district) return { district: "", locality: "" };
  const locality = district.localities.some(
    (item) => item.slug === resolved.localitySlug
  )
    ? resolved.localitySlug
    : "";
  return { district: district.slug, locality };
}

function decorateSampleProduct(
  product: Product,
  categories: MarketplaceCategory[]
): Product {
  const category = findCategoryBySlug(categories, product.category);
  const resolved = resolveCityLocation(product.city);
  return {
    ...product,
    categoryLabel:
      product.categoryLabel ?? category?.name ?? categoryName(product.category),
    sample: true,
    district: product.district ?? resolved?.districtSlug,
    districtName: product.districtName ?? resolved?.districtName,
    locality: product.locality ?? resolved?.localitySlug,
    localityName: product.localityName ?? resolved?.localityName,
    photoUrls:
      product.photoUrls ??
      (sampleProductPhoto(product.slug)
        ? [sampleProductPhoto(product.slug) as string]
        : undefined),
  };
}

function mapListingRow(
  row: ListingRow,
  maps: ListingMaps,
  photoUrls: string[] = [],
  inventory: Map<string, number> = new Map()
): Product | null {
  const category = maps.categoriesById.get(row.category_id);
  if (!category) return null;

  const subcategory = row.subcategory_id
    ? maps.categoriesById.get(row.subcategory_id)
    : undefined;
  const district = maps.districtsById.get(row.district_id);
  const locality = row.locality_id
    ? maps.localitiesById.get(row.locality_id)
    : undefined;

  const condition = CONDITION_VALUES.includes(row.condition as ProductCondition)
    ? (row.condition as ProductCondition)
    : "New";
  const rawPrice = typeof row.price === "number" ? row.price : Number(row.price);
  const price = Number.isFinite(rawPrice) ? rawPrice : 0;
  const city = locality?.name ?? district?.name ?? "Sierra Leone";
  const slug = maps.staticSlugs.has(row.slug) ? `listing-${row.slug}` : row.slug;

  return {
    slug,
    name: row.title,
    category: category.slug,
    categoryLabel: category.name,
    subcategory: subcategory?.slug,
    subcategoryLabel: subcategory?.name,
    price,
    priceUnit: row.price_unit ?? undefined,
    condition,
    city,
    area: row.area ?? undefined,
    district: district?.slug,
    districtName: district?.name,
    locality: locality?.slug,
    localityName: locality?.name,
    description: row.description,
    features: row.features ?? [],
    keywords: [],
    seller: {
      name: row.seller_name?.trim() || "CTMarket seller",
      type: row.seller_type === "business" ? "Business" : "Individual",
      rating: null,
    },
    postedAt: row.created_at.slice(0, 10),
    sample: false,
    image: "generic" as ProductImageKind,
    photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
    listingId: row.id,
    sellerId: row.seller_id,
    stockQuantity: inventory.get(row.id) ?? 0,
  };
}

type ListingMaps = {
  categoriesById: Map<string, MarketplaceCategory>;
  districtsById: Map<string, MarketplaceDistrict>;
  localitiesById: Map<string, MarketplaceLocality>;
  staticSlugs: Set<string>;
};

function buildListingMaps(
  categories: MarketplaceCategory[],
  directory: LocationDirectory
): ListingMaps {
  const categoriesById = new Map<string, MarketplaceCategory>();
  for (const category of categories) {
    if (category.id) categoriesById.set(category.id, category);
  }

  const districtsById = new Map<string, MarketplaceDistrict>();
  const localitiesById = new Map<string, MarketplaceLocality>();
  for (const district of directory.districts) {
    if (district.id) districtsById.set(district.id, district);
    for (const locality of district.localities) {
      if (locality.id) localitiesById.set(locality.id, locality);
    }
  }

  return {
    categoriesById,
    districtsById,
    localitiesById,
    staticSlugs: new Set(sampleProducts.map((product) => product.slug)),
  };
}

type ListingPhotoRow = {
  listing_id: string;
  storage_path: string;
};

async function loadPhotoUrlsByListing(
  supabase: SupabaseClient,
  listingIds: string[]
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (listingIds.length === 0) return result;

  try {
    const { data, error } = await supabase
      .from("listing_photos")
      .select("listing_id, storage_path")
      .in("listing_id", listingIds)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error || !data) return result;

    for (const row of data as ListingPhotoRow[]) {
      const url = listingPhotoPublicUrl(row.storage_path);
      if (!url) continue;
      const list = result.get(row.listing_id) ?? [];
      if (list.length >= MAX_LISTING_PHOTOS) continue;
      list.push(url);
      result.set(row.listing_id, list);
    }
  } catch {
    return result;
  }
  return result;
}

async function loadInventoryByListing(
  supabase: SupabaseClient,
  listingIds: string[]
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (listingIds.length === 0) return result;

  try {
    const { data, error } = await supabase
      .from("listing_inventory")
      .select("listing_id, stock_quantity")
      .in("listing_id", listingIds);

    if (error || !data) return result;

    for (const row of data as { listing_id: string; stock_quantity: number }[]) {
      const quantity = Number(row.stock_quantity);
      if (Number.isFinite(quantity) && quantity >= 0) {
        result.set(row.listing_id, quantity);
      }
    }
  } catch {
    return result;
  }
  return result;
}

export const getSampleProducts = cache(async (): Promise<Product[]> => {
  const categories = await getPublicCategories();
  return sampleProducts.map((product) =>
    decorateSampleProduct(product, categories)
  );
});

export const CATALOG_PAGE_SIZE = 24;

export type LiveLoadStatus = "ok" | "unavailable" | "error";

export type CatalogFilters = {
  q?: string;
  categorySet?: string[];
  city?: string;
  districtSlug?: string;
  localitySlug?: string;
  sort?: SortOption;
  featuredOnly?: boolean;
  rotationSeed?: string;
};

export type PaginatedProducts = {
  items: Product[];
  total: number;
  liveTotal: number;
  sampleTotal: number;
  page: number;
  totalPages: number;
  liveStatus: LiveLoadStatus;
};

type LiveFilterSpec = {
  searchActive: boolean;
  searchTerm: string;
  categoryIds: string[] | null;
  districtId: string | null;
  localityId: string | null;
  cityActive: boolean;
  cityDistrictId: string | null;
  cityLocalityId: string | null;
  impossible: boolean;
};

function resolveLiveSpec(
  filters: CatalogFilters,
  categories: MarketplaceCategory[],
  directory: LocationDirectory
): LiveFilterSpec {
  const spec: LiveFilterSpec = {
    searchActive: false,
    searchTerm: "",
    categoryIds: null,
    districtId: null,
    localityId: null,
    cityActive: false,
    cityDistrictId: null,
    cityLocalityId: null,
    impossible: false,
  };

  const rawQuery = (filters.q ?? "").trim();
  if (rawQuery) {
    const term = sanitizeSearchTerm(rawQuery);
    if (!term) spec.impossible = true;
    else {
      spec.searchActive = true;
      spec.searchTerm = term;
    }
  }

  if (filters.categorySet && filters.categorySet.length > 0) {
    const allowed = new Set(filters.categorySet);
    const ids = categories
      .filter((category) => category.id && allowed.has(category.slug))
      .map((category) => category.id as string);
    if (ids.length === 0) spec.impossible = true;
    else spec.categoryIds = ids;
  }

  let selectedDistrict: MarketplaceDistrict | undefined;
  if (filters.districtSlug) {
    selectedDistrict = directory.districts.find(
      (district) => district.slug === filters.districtSlug
    );
    if (!selectedDistrict?.id) spec.impossible = true;
    else spec.districtId = selectedDistrict.id;
  }

  if (filters.localitySlug) {
    const district =
      selectedDistrict ??
      directory.districts.find((item) =>
        item.localities.some(
          (locality) => locality.slug === filters.localitySlug
        )
      );
    const locality = district?.localities.find(
      (item) => item.slug === filters.localitySlug
    );
    if (!locality?.id) spec.impossible = true;
    else spec.localityId = locality.id;
  }

  if (filters.city?.trim()) {
    const resolved = resolveCityLocation(filters.city);
    const district = resolved
      ? directory.districts.find(
          (item) => item.slug === resolved.districtSlug
        )
      : undefined;
    if (!resolved || !district?.id) {
      spec.impossible = true;
    } else {
      spec.cityActive = true;
      spec.cityDistrictId = district.id;
      const locality = district.localities.find(
        (item) => item.slug === resolved.localitySlug
      );
      spec.cityLocalityId = locality?.id ?? null;
    }
  }

  return spec;
}

type LiveQueryChain = {
  or(filters: string): LiveQueryChain;
  eq(column: string, value: string): LiveQueryChain;
  in(column: string, values: string[]): LiveQueryChain;
};

function applyLiveSpec(query: unknown, spec: LiveFilterSpec): LiveQueryChain {
  let chain = query as LiveQueryChain;

  if (spec.searchActive) {
    const term = spec.searchTerm;
    chain = chain.or(
      `title.ilike.%${term}%,description.ilike.%${term}%,seller_name.ilike.%${term}%,area.ilike.%${term}%`
    );
  }
  if (spec.categoryIds && spec.categoryIds.length > 0) {
    const ids = spec.categoryIds.join(",");
    chain = chain.or(
      `category_id.in.(${ids}),subcategory_id.in.(${ids})`
    );
  }
  if (spec.districtId) chain = chain.eq("district_id", spec.districtId);
  if (spec.localityId) chain = chain.eq("locality_id", spec.localityId);
  if (spec.cityActive) {
    const localityIds = spec.cityLocalityId ? [spec.cityLocalityId] : [];
    const districtIds = spec.cityDistrictId ? [spec.cityDistrictId] : [];
    if (localityIds.length > 0 && districtIds.length > 0) {
      chain = chain.or(
        `district_id.in.(${districtIds.join(",")}),locality_id.in.(${localityIds.join(",")})`
      );
    } else if (districtIds.length > 0) {
      chain = chain.in("district_id", districtIds);
    } else if (localityIds.length > 0) {
      chain = chain.in("locality_id", localityIds);
    }
  }
  return chain;
}

type LiveCountResult = {
  count: number | null;
  error: { code?: string } | null;
};

type LiveRowsResult = {
  data: ListingRow[] | null;
  error: { code?: string } | null;
};

type ListingKeyRow = {
  id: string;
  seller_id: string;
};

const LIVE_KEY_BATCH_SIZE = 500;
const LIVE_KEY_MAX_BATCHES = 100;

const UNFILTERED_LIVE_SPEC: LiveFilterSpec = {
  searchActive: false,
  searchTerm: "",
  categoryIds: null,
  districtId: null,
  localityId: null,
  cityActive: false,
  cityDistrictId: null,
  cityLocalityId: null,
  impossible: false,
};

function isExplicitSort(sort: SortOption | undefined): boolean {
  return sort === "price-asc" || sort === "price-desc" || sort === "newest";
}

function sampleRotationEntry(product: Product): RotationEntry & {
  product: Product;
} {
  const seller = product.seller.name.trim().toLowerCase() || "unknown";
  return {
    key: `sample:${product.slug}`,
    seller: `sample:${seller}`,
    featured: Boolean(product.featured),
    product,
  };
}

function rotateSampleProducts(
  list: Product[],
  seed: string,
  collection: string,
  preserveFeatured = true
): Product[] {
  return rotateEntries(list.map(sampleRotationEntry), {
    seed,
    collection,
    preserveFeatured,
  }).map((entry) => entry.product);
}

function rankLiveKeyIds(
  keys: ListingKeyRow[],
  seed: string,
  collection: string
): string[] {
  return rotateEntries(
    keys.map((row) => ({ key: row.id, seller: row.seller_id })),
    { seed, collection }
  ).map((entry) => entry.key);
}

function liveErrorStatus(code: string | undefined): LiveLoadStatus {
  return code === "NETWORK"
    ? "error"
    : isMissingRelationError(code) || isMissingColumnError(code)
      ? "unavailable"
      : "error";
}

async function fetchLiveListingKeys(
  supabase: SupabaseClient,
  spec: LiveFilterSpec
): Promise<{ keys: ListingKeyRow[]; error: { code?: string } | null }> {
  const keys: ListingKeyRow[] = [];
  for (let batch = 0; batch < LIVE_KEY_MAX_BATCHES; batch += 1) {
    const from = batch * LIVE_KEY_BATCH_SIZE;
    const base = supabase
      .from("listings")
      .select("id, seller_id")
      .eq("status", "published")
      .order("id", { ascending: true });
    const query = applyLiveSpec(base, spec) as unknown as {
      range(
        from: number,
        to: number
      ): PromiseLike<{ data: ListingKeyRow[] | null; error: { code?: string } | null }>;
    };
    const { data, error } = await query.range(
      from,
      from + LIVE_KEY_BATCH_SIZE - 1
    );
    if (error) return { keys: [], error };
    const rows = data ?? [];
    keys.push(...rows);
    if (rows.length < LIVE_KEY_BATCH_SIZE) break;
  }
  return { keys, error: null };
}

async function fetchLiveListingRowsByIds(
  supabase: SupabaseClient,
  spec: LiveFilterSpec,
  ids: string[]
): Promise<{ data: ListingRow[] | null; error: { code?: string } | null }> {
  if (ids.length === 0) return { data: [], error: null };
  try {
    const base = supabase
      .from("listings")
      .select("*")
      .eq("status", "published")
      .in("id", ids);
    const query = applyLiveSpec(base, spec) as unknown as PromiseLike<LiveRowsResult>;
    const result = await query;
    return { data: result.data, error: result.error };
  } catch {
    return { data: null, error: { code: "EXCEPTION" } };
  }
}

async function loadLiveProductsForRows(
  supabase: SupabaseClient,
  maps: ListingMaps,
  rows: ListingRow[],
  orderedIds?: string[]
): Promise<Product[]> {
  if (rows.length === 0) return [];
  const [photoMap, inventory] = await Promise.all([
    loadPhotoUrlsByListing(
      supabase,
      rows.map((row) => row.id)
    ),
    loadInventoryByListing(
      supabase,
      rows.map((row) => row.id)
    ),
  ]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = orderedIds
    ? orderedIds
        .map((id) => byId.get(id))
        .filter((row): row is ListingRow => Boolean(row))
    : rows;
  return ordered
    .map((row) => mapListingRow(row, maps, photoMap.get(row.id), inventory))
    .filter((product): product is Product => product !== null);
}

export const getPaginatedProducts = cache(
  async (
    filters: CatalogFilters,
    requestedPage: number,
    pageSize = CATALOG_PAGE_SIZE
  ): Promise<PaginatedProducts> => {
    const [categories, directory, supabase] = await Promise.all([
      getPublicCategories(),
      getLocationDirectory(),
      createSupabasePublicClient(),
    ]);

    const samples = sampleProducts.map((product) =>
      decorateSampleProduct(product, categories)
    );
    const sampleFiltered = filterProductList(samples, {
      q: filters.q ?? "",
      categorySet: filters.categorySet,
      city: filters.city,
      district: filters.districtSlug,
      locality: filters.localitySlug,
      sort: filters.sort,
      featuredOnly: filters.featuredOnly,
    });
    const rotationActive = !isExplicitSort(filters.sort);
    const seed = resolveRotationSeed(filters.rotationSeed);
    const sampleCollection = filters.featuredOnly
      ? "listings:samples:featured-only"
      : "listings:samples";
    const rankedSamples = rotationActive
      ? rotateSampleProducts(sampleFiltered, seed, sampleCollection, true)
      : sampleFiltered;
    const sampleTotal = rankedSamples.length;

    const dbReady =
      Boolean(supabase) &&
      isDatabaseCategories(categories) &&
      directory.source === "database";
    const liveAllowed = dbReady && !filters.featuredOnly;

    let liveStatus: LiveLoadStatus = "ok";
    let liveTotal = 0;
    let liveItems: Product[] = [];
    let rankedLiveIds: string[] = [];

    let spec: LiveFilterSpec | null = null;
    if (!dbReady) {
      liveStatus = "unavailable";
    } else if (liveAllowed && supabase) {
      const resolved = resolveLiveSpec(filters, categories, directory);
      if (!resolved.impossible) spec = resolved;
    }

    if (spec && supabase && rotationActive) {
      try {
        const keyResult = await fetchLiveListingKeys(supabase, spec);
        if (keyResult.error) {
          liveStatus = liveErrorStatus(keyResult.error.code);
          liveTotal = 0;
        } else {
          rankedLiveIds = rankLiveKeyIds(keyResult.keys, seed, "listings:live");
          liveTotal = rankedLiveIds.length;
        }
      } catch {
        liveStatus = "error";
        liveTotal = 0;
      }
    } else if (spec && supabase) {
      try {
        const countQuery = applyLiveSpec(
          supabase
            .from("listings")
            .select("id", { count: "exact", head: true })
            .eq("status", "published"),
          spec
        ) as unknown as PromiseLike<LiveCountResult>;
        const countResult = await countQuery;
        if (countResult.error) {
          liveStatus = liveErrorStatus(countResult.error.code);
          liveTotal = 0;
        } else {
          liveTotal = countResult.count ?? 0;
        }
      } catch {
        liveStatus = "error";
        liveTotal = 0;
      }
    }

    let total = liveTotal + sampleTotal;
    let totalPages = Math.max(1, Math.ceil(total / pageSize));
    let page = Math.min(
      Math.max(1, Math.trunc(requestedPage) || 1),
      totalPages
    );
    let offset = (page - 1) * pageSize;
    let sampleOffset = offset < liveTotal ? 0 : offset - liveTotal;

    if (spec && supabase && liveTotal > 0) {
      const liveSliceCount =
        offset < liveTotal ? Math.min(pageSize, liveTotal - offset) : 0;

      if (liveSliceCount > 0) {
        try {
          if (rotationActive) {
            const liveSliceIds = rankedLiveIds.slice(
              offset,
              offset + liveSliceCount
            );
            const rowsResult = await fetchLiveListingRowsByIds(
              supabase,
              spec,
              liveSliceIds
            );
            if (rowsResult.error || !rowsResult.data) {
              liveStatus = liveErrorStatus(rowsResult.error?.code);
              liveTotal = 0;
              liveItems = [];
              total = sampleTotal;
              totalPages = Math.max(1, Math.ceil(total / pageSize));
              page = Math.min(page, totalPages);
              offset = (page - 1) * pageSize;
              sampleOffset = offset;
            } else {
              const maps = buildListingMaps(categories, directory);
              liveItems = (
                await loadLiveProductsForRows(
                  supabase,
                  maps,
                  rowsResult.data,
                  liveSliceIds
                )
              ).slice(0, liveSliceCount);
            }
          } else {
            const priceSort =
              filters.sort === "price-asc" || filters.sort === "price-desc";
            const orderColumn = priceSort ? "price" : "created_at";
            const ascending = filters.sort === "price-asc";
            const base = supabase
              .from("listings")
              .select("*")
              .eq("status", "published")
              .order(orderColumn, { ascending })
              .order("created_at", { ascending: false });
            const rowQuery = applyLiveSpec(base, spec) as unknown as {
              range(
                from: number,
                to: number
              ): PromiseLike<LiveRowsResult>;
            };
            const rowsResult = await rowQuery.range(
              offset,
              offset + liveSliceCount - 1
            );

            if (rowsResult.error || !rowsResult.data) {
              liveStatus = liveErrorStatus(rowsResult.error?.code);
              liveTotal = 0;
              liveItems = [];
              total = sampleTotal;
              totalPages = Math.max(1, Math.ceil(total / pageSize));
              page = Math.min(page, totalPages);
              offset = (page - 1) * pageSize;
              sampleOffset = offset;
            } else {
              const maps = buildListingMaps(categories, directory);
              const rows = rowsResult.data as ListingRow[];
              liveItems = (
                await loadLiveProductsForRows(supabase, maps, rows)
              ).slice(0, liveSliceCount);
            }
          }
        } catch {
          liveStatus = "error";
          liveTotal = 0;
          liveItems = [];
          total = sampleTotal;
          totalPages = Math.max(1, Math.ceil(total / pageSize));
          page = Math.min(page, totalPages);
          offset = (page - 1) * pageSize;
          sampleOffset = offset;
        }
      }
    } else if (spec && supabase) {
      sampleOffset = offset;
    }

    const sampleTake = Math.max(0, pageSize - liveItems.length);
    const sampleItems = rankedSamples.slice(
      sampleOffset,
      sampleOffset + sampleTake
    );

    return {
      items: [...liveItems, ...sampleItems],
      total,
      liveTotal,
      sampleTotal,
      page,
      totalPages,
      liveStatus,
    };
  }
);

export const getHomepageProducts = cache(
  async (rotationSeed: string, limit = 8): Promise<Product[]> => {
    const [categories, directory, supabase] = await Promise.all([
      getPublicCategories(),
      getLocationDirectory(),
      createSupabasePublicClient(),
    ]);
    const seed = resolveRotationSeed(rotationSeed);
    const size = Math.min(Math.max(Math.trunc(limit) || 8, 1), 24);
    const samples = sampleProducts.map((product) =>
      decorateSampleProduct(product, categories)
    );
    const rankedSamples = rotateSampleProducts(
      samples,
      seed,
      "listings:homepage:samples",
      true
    );

    const dbReady =
      Boolean(supabase) &&
      isDatabaseCategories(categories) &&
      directory.source === "database";
    let liveItems: Product[] = [];
    if (dbReady && supabase) {
      try {
        const keyResult = await fetchLiveListingKeys(
          supabase,
          UNFILTERED_LIVE_SPEC
        );
        if (!keyResult.error) {
          const ids = rankLiveKeyIds(
            keyResult.keys,
            seed,
            "listings:homepage"
          ).slice(0, size);
          const rowsResult = await fetchLiveListingRowsByIds(
            supabase,
            UNFILTERED_LIVE_SPEC,
            ids
          );
          if (!rowsResult.error && rowsResult.data) {
            const maps = buildListingMaps(categories, directory);
            liveItems = (
              await loadLiveProductsForRows(
                supabase,
                maps,
                rowsResult.data,
                ids
              )
            ).slice(0, size);
          }
        }
      } catch {
        liveItems = [];
      }
    }

    const sampleTake = Math.max(0, size - liveItems.length);
    return [...liveItems, ...rankedSamples.slice(0, sampleTake)];
  }
);

export const getDiscoverableProductBySlug = cache(
  async (slug: string): Promise<Product | null> => {
    const categories = await getPublicCategories();
    const staticProduct = getProduct(slug);
    if (staticProduct) {
      return decorateSampleProduct(staticProduct, categories);
    }

    const supabase = await createSupabasePublicClient();
    if (!supabase) return null;

    const candidates = [slug];
    if (slug.startsWith("listing-") && slug.length > 8) {
      candidates.push(slug.slice(8));
    }

    try {
      const { data, error } = await supabase
        .from("listings")
        .select("*")
        .eq("status", "published")
        .in("slug", candidates)
        .limit(2);
      if (error || !data) return null;

      const directory = await getLocationDirectory();
      const maps = buildListingMaps(categories, directory);
      const rows = data as ListingRow[];
      const [photoMap, inventory] = await Promise.all([
        loadPhotoUrlsByListing(
          supabase,
          rows.map((row) => row.id)
        ),
        loadInventoryByListing(
          supabase,
          rows.map((row) => row.id)
        ),
      ]);

      for (const row of rows) {
        const mapped = mapListingRow(
          row,
          maps,
          photoMap.get(row.id),
          inventory
        );
        if (mapped && mapped.slug === slug) return mapped;
      }
    } catch {
      return null;
    }
    return null;
  }
);

export const getRelatedProducts = cache(
  async (
    product: Product,
    rotationSeed?: string,
    limit = 4
  ): Promise<Product[]> => {
    const [categories, directory] = await Promise.all([
      getPublicCategories(),
      getLocationDirectory(),
    ]);
    const seed = resolveRotationSeed(rotationSeed);
    const size = Math.min(Math.max(Math.trunc(limit) || 4, 1), 12);

    const relatedSamples = rotateSampleProducts(
      sampleProducts
        .map((sample) => decorateSampleProduct(sample, categories))
        .filter(
          (candidate) =>
            candidate.slug !== product.slug &&
            (candidate.category === product.category ||
              (product.subcategory !== undefined &&
                candidate.subcategory === product.subcategory))
        ),
      seed,
      "listings:related:samples",
      false
    );

    const supabase = await createSupabasePublicClient();
    if (
      !supabase ||
      !isDatabaseCategories(categories) ||
      directory.source !== "database"
    ) {
      return relatedSamples.slice(0, size);
    }

    const categoryIds: string[] = [];
    const mainCategory = categories.find(
      (category) => category.slug === product.category && category.id
    );
    if (mainCategory?.id) categoryIds.push(mainCategory.id);
    if (product.subcategory) {
      const subcategory = categories.find(
        (category) => category.slug === product.subcategory && category.id
      );
      if (subcategory?.id) categoryIds.push(subcategory.id);
    }
    if (categoryIds.length === 0) return relatedSamples.slice(0, size);

    try {
      const spec: LiveFilterSpec = {
        ...UNFILTERED_LIVE_SPEC,
        categoryIds,
      };
      const keyResult = await fetchLiveListingKeys(supabase, spec);
      if (keyResult.error) return relatedSamples.slice(0, size);
      const keys = keyResult.keys.filter((row) => row.id !== product.listingId);
      const ids = rankLiveKeyIds(keys, seed, "listings:related:live").slice(
        0,
        size + 4
      );
      if (ids.length === 0) return relatedSamples.slice(0, size);
      const rowsResult = await fetchLiveListingRowsByIds(supabase, spec, ids);
      if (rowsResult.error || !rowsResult.data) {
        return relatedSamples.slice(0, size);
      }
      const maps = buildListingMaps(categories, directory);
      const live = (
        await loadLiveProductsForRows(supabase, maps, rowsResult.data, ids)
      )
        .filter((item) => item.slug !== product.slug)
        .slice(0, size);
      return [...live, ...relatedSamples.slice(0, size)].slice(0, size);
    } catch {
      return relatedSamples.slice(0, size);
    }
  }
);

export async function getProductsByListingIds(
  ids: string[]
): Promise<Product[]> {
  if (ids.length === 0) return [];

  const [categories, directory, supabase] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
    createSupabasePublicClient(),
  ]);
  if (
    !supabase ||
    !isDatabaseCategories(categories) ||
    directory.source !== "database"
  ) {
    return [];
  }

  try {
    const { data, error } = await supabase
      .from("listings")
      .select("*")
      .in("id", ids)
      .eq("status", "published");
    if (error || !data) return [];

    const maps = buildListingMaps(categories, directory);
    const rows = data as ListingRow[];
    const [photoMap, inventory] = await Promise.all([
      loadPhotoUrlsByListing(
        supabase,
        rows.map((row) => row.id)
      ),
      loadInventoryByListing(
        supabase,
        rows.map((row) => row.id)
      ),
    ]);
    const byId = new Map<string, Product>();
    for (const row of rows) {
      const mapped = mapListingRow(row, maps, photoMap.get(row.id), inventory);
      if (mapped) byId.set(row.id, mapped);
    }
    return ids
      .map((id) => byId.get(id))
      .filter((product): product is Product => Boolean(product));
  } catch {
    return [];
  }
}

export const getListingCategoryCounts = cache(
  async (): Promise<{ counts: Map<string, number>; available: boolean }> => {
    const counts = new Map<string, number>();
    const supabase = await createSupabasePublicClient();
    if (!supabase) return { counts, available: false };

    try {
      const { data, error } = await supabase.rpc(
        "public_listing_category_counts"
      );
      if (error || !Array.isArray(data)) {
        return { counts, available: false };
      }

      for (const raw of data as {
        category_id: string | null;
        subcategory_id: string | null;
        listing_count: number | string;
      }[]) {
        const count = Number(raw.listing_count);
        if (!Number.isFinite(count)) continue;
        if (raw.category_id) {
          counts.set(
            raw.category_id,
            (counts.get(raw.category_id) ?? 0) + count
          );
        }
        if (raw.subcategory_id) {
          counts.set(
            raw.subcategory_id,
            (counts.get(raw.subcategory_id) ?? 0) + count
          );
        }
      }
      return { counts, available: true };
    } catch {
      return { counts, available: false };
    }
  }
);

export function slugifySlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function categoryDisplayName(
  product: Product,
  categories: MarketplaceCategory[]
): string {
  return (
    product.categoryLabel ??
    findCategoryBySlug(categories, product.category)?.name ??
    getCategory(product.category)?.name ??
    categoryName(product.category)
  );
}
