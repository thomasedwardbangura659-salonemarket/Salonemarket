import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import Pagination from "@/components/Pagination";
import ProductCard from "@/components/products/ProductCard";
import ProductToolbar from "@/components/products/ProductToolbar";
import { isSortOption } from "@/data/catalog";
import { sanitizeSearchTerm } from "@/lib/db-errors";
import {
  categorySubtreeSlugs,
  childrenOfCategory,
  findCategoryBySlug,
  getLocationDirectory,
  getPaginatedProducts,
  getPublicCategories,
} from "@/lib/marketplace";
import { getRotationSeed } from "@/lib/rotation-server";

type CategoryPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const categories = await getPublicCategories();
  const category = findCategoryBySlug(categories, slug);
  if (!category) return { title: "Category not found — CTMarket" };
  return {
    title: `${category.name} — CTMarket`,
    description:
      category.description ||
      category.tagline ||
      `Browse ${category.name} listings on CTMarket.`,
  };
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CategoryPage({
  params,
  searchParams,
}: CategoryPageProps) {
  const { slug } = await params;
  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);
  const category = findCategoryBySlug(categories, slug);
  if (!category) notFound();
  const categorySlug = category.slug;

  const parentCategory = category.parentSlug
    ? findCategoryBySlug(categories, category.parentSlug)
    : undefined;
  const subcategories = category.parentSlug
    ? []
    : childrenOfCategory(categories, category.slug);

  const queryParams = await searchParams;
  const rawQuery = firstValue(queryParams.q) ?? "";
  const q = sanitizeSearchTerm(rawQuery);
  const city = firstValue(queryParams.city) ?? "";
  const districtParam = firstValue(queryParams.district) ?? "";
  const localityParam = firstValue(queryParams.locality) ?? "";
  const sortParam = firstValue(queryParams.sort) ?? "";
  const pageParam = Number.parseInt(firstValue(queryParams.page) ?? "", 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;

  const districtEntry = directory.districts.find(
    (item) => item.slug === districtParam
  );
  const district = districtEntry ? districtEntry.slug : "";
  const locality =
    districtEntry &&
    districtEntry.localities.some((item) => item.slug === localityParam)
      ? localityParam
      : "";

  const categorySet = categorySubtreeSlugs(categories, category.slug) ?? [
    category.slug,
  ];

  const rotationSeed = await getRotationSeed();
  const result = await getPaginatedProducts(
    {
      q,
      city: city.trim() || undefined,
      districtSlug: district || undefined,
      localitySlug: locality || undefined,
      sort: isSortOption(sortParam) ? sortParam : undefined,
      categorySet,
      rotationSeed,
    },
    requestedPage
  );

  function hrefForPage(page: number): string {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (city.trim()) query.set("city", city.trim());
    if (district) query.set("district", district);
    if (locality) query.set("locality", locality);
    if (isSortOption(sortParam)) query.set("sort", sortParam);
    if (page > 1) query.set("page", String(page));
    const queryString = query.toString();
    return queryString
      ? `/categories/${categorySlug}?${queryString}`
      : `/categories/${categorySlug}`;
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
            <Link href="/categories" className="hover:text-primary-text-hover">
              Categories
            </Link>
            {parentCategory ? (
              <>
                <span className="mx-2">/</span>
                <Link
                  href={`/categories/${parentCategory.slug}`}
                  className="hover:text-primary-text-hover"
                >
                  {parentCategory.name}
                </Link>
              </>
            ) : null}
            <span className="mx-2">/</span>
            <span className="text-foreground">{category.name}</span>
          </nav>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                {category.name}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
                {category.description ||
                  category.tagline ||
                  "Browse listings in this category."}
              </p>
            </div>
            <span className="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold text-primary-text">
              {result.total} {result.total === 1 ? "listing" : "listings"}
            </span>
          </div>
          {subcategories.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {subcategories.map((child) => (
                <Link
                  key={child.slug}
                  href={`/categories/${child.slug}`}
                  className="inline-flex min-h-11 items-center rounded-full border border-border bg-gray-50 px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                >
                  {child.name}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Suspense
          fallback={
            <div className="h-[76px] rounded-xl border border-border bg-white" />
          }
        >
          <ProductToolbar
            categories={categories.map(({ slug: value, name, parentSlug }) => ({
              slug: value,
              name,
              parentSlug,
            }))}
            locations={toolbarLocations}
            showCategory={false}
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
            Showing{" "}
            <span className="font-semibold text-foreground">
              {result.total}
            </span>{" "}
            {result.total === 1 ? "product" : "products"} in {category.name}
            {q ? <> matching &ldquo;{q}&rdquo;</> : null}
          </p>
          <Link
            href="/categories"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text transition-colors hover:text-primary-text-hover"
          >
            ← All categories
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
            <h2 className="text-lg font-semibold">
              No products match your filters
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              Try a different search word, or view all products in this
              category.
            </p>
            <Link
              href={`/categories/${category.slug}`}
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
