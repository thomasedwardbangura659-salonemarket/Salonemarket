import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import Pagination from "@/components/Pagination";
import AdvertisementCard from "@/components/advertisements/AdvertisementCard";
import ProductCard from "@/components/products/ProductCard";
import ProductToolbar from "@/components/products/ProductToolbar";
import { isSortOption } from "@/data/catalog";
import { getPublicAdvertisements } from "@/lib/advertisements-data";
import { sanitizeSearchTerm } from "@/lib/db-errors";
import {
  categorySubtreeSlugs,
  findCategoryBySlug,
  getLocationDirectory,
  getPaginatedProducts,
  getPublicCategories,
} from "@/lib/marketplace";
import { getRotationSeed } from "@/lib/rotation-server";

export const metadata: Metadata = {
  title: "Browse Listings — CTMarket",
  description:
    "Browse live and sample listings for food, fashion, electronics, phones, vehicles, property, agriculture and more across all 16 districts of Sierra Leone. Prices in new Leones (SLE).",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const rawQuery = firstValue(params.q) ?? "";
  const q = sanitizeSearchTerm(rawQuery);
  const categoryParam = firstValue(params.category) ?? "";
  const city = firstValue(params.city) ?? "";
  const districtParam = firstValue(params.district) ?? "";
  const localityParam = firstValue(params.locality) ?? "";
  const sortParam = firstValue(params.sort) ?? "";
  const featuredOnly = firstValue(params.featured) === "true";
  const pageParam = Number.parseInt(firstValue(params.page) ?? "", 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;

  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);

  const category = categoryParam
    ? findCategoryBySlug(categories, categoryParam)
    : undefined;
  const categorySet = category
    ? (categorySubtreeSlugs(categories, category.slug) ?? undefined)
    : undefined;

  const districtEntry = directory.districts.find(
    (item) => item.slug === districtParam
  );
  const district = districtEntry ? districtEntry.slug : "";
  const locality =
    districtEntry &&
    districtEntry.localities.some((item) => item.slug === localityParam)
      ? localityParam
      : "";

  const rotationSeed = await getRotationSeed();
  const [result, matchingAds] = await Promise.all([
    getPaginatedProducts(
      {
        q,
        categorySet,
        city: city.trim() || undefined,
        districtSlug: district || undefined,
        localitySlug: locality || undefined,
        sort: isSortOption(sortParam) ? sortParam : undefined,
        featuredOnly,
        rotationSeed,
      },
      requestedPage
    ),
    q
      ? getPublicAdvertisements({ q, limit: 4, rotationSeed })
      : Promise.resolve(null),
  ]);

  function hrefForPage(page: number): string {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (category) query.set("category", category.slug);
    if (city.trim()) query.set("city", city.trim());
    if (district) query.set("district", district);
    if (locality) query.set("locality", locality);
    if (isSortOption(sortParam)) query.set("sort", sortParam);
    if (featuredOnly) query.set("featured", "true");
    if (page > 1) query.set("page", String(page));
    const queryString = query.toString();
    return queryString ? `/products?${queryString}` : "/products";
  }

  if (result.total > 0 && requestedPage > result.totalPages) {
    redirect(hrefForPage(result.totalPages));
  }

  const toolbarLocations = directory.districts.map((item) => ({
    slug: item.slug,
    name: item.name,
    localities: item.localities.map((localityItem) => ({
      slug: localityItem.slug,
      name: localityItem.name,
    })),
  }));

  return (
    <div className="bg-gray-50">
      <section className="border-b border-border bg-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <nav aria-label="Breadcrumb" className="text-xs text-muted">
            <Link href="/" className="hover:text-primary-text-hover">
              Home
            </Link>
            <span className="mx-2">/</span>
            <span className="text-foreground">Browse</span>
          </nav>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
            {featuredOnly ? "Featured Listings" : "Browse Listings"}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
            Explore products from sellers across Sierra Leone. Prices are shown
            in new Leones (SLE). Products marked as live are posted by approved
            sellers, alongside sample products for preview.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Suspense
          fallback={
            <div className="h-[76px] rounded-xl border border-border bg-white" />
          }
        >
          <ProductToolbar
            categories={categories.map(({ slug, name, parentSlug }) => ({
              slug,
              name,
              parentSlug,
            }))}
            locations={toolbarLocations}
          />
        </Suspense>

        {result.liveStatus === "unavailable" ? (
          <FormAlert tone="warning">
            <span className="block pt-2">
              Products from sellers are not available right now. Showing sample
              products only.
            </span>
          </FormAlert>
        ) : result.liveStatus === "error" ? (
          <FormAlert tone="warning">
            <span className="block pt-2">
              Products from sellers could not be loaded right now. Showing
              sample products only — refresh the page to try again.
            </span>
          </FormAlert>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">
            <span className="font-semibold text-foreground">
              {result.total}
            </span>{" "}
            {result.total === 1 ? "product" : "products"}
            {q ? <> matching &ldquo;{q}&rdquo;</> : null}
          </p>
          <Link
            href="/categories"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text transition-colors hover:text-primary-text-hover"
          >
            Browse by category →
          </Link>
        </div>

        {q && matchingAds && !matchingAds.unavailable && matchingAds.total > 0 ? (
          <section className="mt-6 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold">
                Advertisements matching &ldquo;{q}&rdquo;
              </h2>
              <Link
                href={`/advertisements?q=${encodeURIComponent(q)}`}
                className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                See all {matchingAds.total} advertisements →
              </Link>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {matchingAds.items.map((ad) => (
                <AdvertisementCard key={ad.id} ad={ad} compact />
              ))}
            </div>
          </section>
        ) : null}

        {result.items.length > 0 ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
            {result.items.map((product, index) => (
              <ProductCard key={product.slug} product={product} index={index} />
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-dashed border-border bg-white px-6 py-16 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary-light text-primary-text">
              <svg
                className="h-7 w-7"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </div>
            <h2 className="mt-4 text-lg font-semibold">No products found</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              Try a different search word, or clear your filters to see all
              products.
            </p>
            <Link
              href="/products"
              className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              Clear filters
            </Link>
          </div>
        )}

        <Pagination
          page={result.page}
          totalPages={result.totalPages}
          buildHref={hrefForPage}
          className="mt-8"
        />
      </div>
    </div>
  );
}
