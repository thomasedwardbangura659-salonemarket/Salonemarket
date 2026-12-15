import { cache } from "react";
import {
  allCategories,
  categoryName,
  getCategory,
  getProduct,
  products as sampleProducts,
  type Category,
  type Product,
  type ProductCondition,
  type ProductImageKind,
} from "@/data/catalog";
import {
  resolveCityLocation,
  staticDistricts,
  type LocalityKind,
  type Province,
} from "@/data/locations";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
    const supabase = await createSupabaseServerClient();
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
    const supabase = await createSupabaseServerClient();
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
  fallback = ""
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
  return fallback;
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
  };
}

function mapListingRow(
  row: ListingRow,
  categoriesById: Map<string, MarketplaceCategory>,
  districtsById: Map<string, MarketplaceDistrict>,
  localitiesById: Map<string, MarketplaceLocality>,
  staticSlugs: Set<string>
): Product | null {
  const category = categoriesById.get(row.category_id);
  if (!category) return null;

  const subcategory = row.subcategory_id
    ? categoriesById.get(row.subcategory_id)
    : undefined;
  const district = districtsById.get(row.district_id);
  const locality = row.locality_id
    ? localitiesById.get(row.locality_id)
    : undefined;

  const condition = CONDITION_VALUES.includes(row.condition as ProductCondition)
    ? (row.condition as ProductCondition)
    : "New";
  const rawPrice = typeof row.price === "number" ? row.price : Number(row.price);
  const price = Number.isFinite(rawPrice) ? rawPrice : 0;
  const city = locality?.name ?? district?.name ?? "Sierra Leone";
  const slug = staticSlugs.has(row.slug) ? `listing-${row.slug}` : row.slug;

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
      name: row.seller_name?.trim() || "Salone Market seller",
      type: row.seller_type === "business" ? "Business" : "Individual",
      rating: null,
    },
    postedAt: row.created_at.slice(0, 10),
    sample: false,
    image: "generic" as ProductImageKind,
  };
}

type ListingMaps = {
  categoriesById: Map<string, MarketplaceCategory>;
  districtsById: Map<string, MarketplaceDistrict>;
  localitiesById: Map<string, MarketplaceLocality>;
  staticSlugs: Set<string>;
};

async function loadLiveListingRows(): Promise<{
  rows: ListingRow[];
  maps: ListingMaps;
} | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("listings")
    .select("*")
    .eq("status", "published")
    .order("created_at", { ascending: false })
    .limit(300);

  if (error || !data) return null;

  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);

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
    rows: data as ListingRow[],
    maps: {
      categoriesById,
      districtsById,
      localitiesById,
      staticSlugs: new Set(sampleProducts.map((product) => product.slug)),
    },
  };
}

export const getDiscoverableProducts = cache(async (): Promise<Product[]> => {
  const categories = await getPublicCategories();

  const samples = sampleProducts.map((product) =>
    decorateSampleProduct(product, categories)
  );

  const live = await loadLiveListingRows();
  if (!live) return samples;

  const mapped = live.rows
    .map((row) =>
      mapListingRow(
        row,
        live.maps.categoriesById,
        live.maps.districtsById,
        live.maps.localitiesById,
        live.maps.staticSlugs
      )
    )
    .filter((product): product is Product => product !== null);

  return [...mapped, ...samples];
});

export const getDiscoverableProductBySlug = cache(
  async (slug: string): Promise<Product | null> => {
    const staticProduct = getProduct(slug);
    if (staticProduct) {
      const categories = await getPublicCategories();
      return decorateSampleProduct(staticProduct, categories);
    }

    const live = await loadLiveListingRows();
    if (!live) return null;

    const mapped = live.rows
      .map((row) =>
        mapListingRow(
          row,
          live.maps.categoriesById,
          live.maps.districtsById,
          live.maps.localitiesById,
          live.maps.staticSlugs
        )
      )
      .filter((product): product is Product => product !== null);

    const direct = mapped.find((product) => product.slug === slug);
    if (direct) return direct;
    if (slug.startsWith("listing-")) {
      return mapped.find((product) => product.slug === slug.slice(8)) ?? null;
    }
    return null;
  }
);

export function relatedDiscoverableProducts(
  product: Product,
  list: Product[],
  limit = 4
): Product[] {
  return list
    .filter(
      (candidate) =>
        candidate.slug !== product.slug &&
        (candidate.category === product.category ||
          (product.subcategory !== undefined &&
            candidate.subcategory === product.subcategory))
    )
    .slice(0, limit);
}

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
