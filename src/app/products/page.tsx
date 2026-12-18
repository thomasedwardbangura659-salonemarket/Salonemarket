import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import Pagination from "@/components/Pagination";
import ProductCard from "@/components/products/ProductCard";
import ProductToolbar from "@/components/products/ProductToolbar";
import { isSortOption } from "@/data/catalog";
import { sanitizeSearchTerm } from "@/lib/db-errors";
import {
  categorySubtreeSlugs,
  findCategoryBySlug,
  getLocationDirectory,
  getPaginatedProducts,
  getPublicCategories,
} from "@/lib/marketplace";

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

  const result = await getPaginatedProducts(
    {
      q,
      categorySet,
      city: city.trim() || undefined,
      districtSlug: district || undefined,
      localitySlug: locality || undefined,
      sort: isSortOption(sortParam) ? sortParam : undefined,
      featuredOnly,
    },
    requestedPage
  );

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
            Explore listings from sellers across Sierra Leone. Prices are shown
            in new Leones (SLE). Live listings are posted by verified sellers,
            alongside sample data for demonstration.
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
              Live seller listings are not available in this environment yet.
              Showing sample listings only.
            </span>
          </FormAlert>
        ) : result.liveStatus === "error" ? (
          <FormAlert tone="warning">
            <span className="block pt-2">
              Live seller listings could not be loaded right now. Showing sample
              listings only — refresh the page to try again.
            </span>
          </FormAlert>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">
            <span className="font-semibold text-foreground">
              {result.total}
            </span>{" "}
            {result.total === 1 ? "listing" : "listings"}
            {q ? <> matching &ldquo;{q}&rdquo;</> : null}
          </p>
          <Link
            href="/categories"
            className="text-sm font-medium text-primary-text transition-colors hover:text-primary-text-hover"
          >
            Browse by category →
          </Link>
        </div>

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
            <h2 className="mt-4 text-lg font-semibold">No listings found</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              Try a different search term or clear your filters to see all
              listings.
            </p>
            <Link
              href="/products"
              className="mt-6 inline-block rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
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
