import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import ProductCard from "@/components/products/ProductCard";
import ProductToolbar from "@/components/products/ProductToolbar";
import { filterProductList, isSortOption } from "@/data/catalog";
import {
  categorySubtreeSlugs,
  childrenOfCategory,
  findCategoryBySlug,
  getDiscoverableProducts,
  getLocationDirectory,
  getPublicCategories,
} from "@/lib/marketplace";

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
  if (!category) return { title: "Category not found — Salone Market" };
  return {
    title: `${category.name} — Salone Market`,
    description:
      category.description ||
      category.tagline ||
      `Browse ${category.name} listings on Salone Market.`,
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
  const [categories, directory, allProducts] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
    getDiscoverableProducts(),
  ]);
  const category = findCategoryBySlug(categories, slug);
  if (!category) notFound();

  const parentCategory = category.parentSlug
    ? findCategoryBySlug(categories, category.parentSlug)
    : undefined;
  const subcategories = category.parentSlug
    ? []
    : childrenOfCategory(categories, category.slug);

  const queryParams = await searchParams;
  const q = firstValue(queryParams.q) ?? "";
  const city = firstValue(queryParams.city) ?? "";
  const districtParam = firstValue(queryParams.district) ?? "";
  const localityParam = firstValue(queryParams.locality) ?? "";
  const sortParam = firstValue(queryParams.sort) ?? "";

  const districtEntry = directory.districts.find(
    (item) => item.slug === districtParam
  );
  const district = districtEntry ? districtEntry.slug : "";
  const locality =
    districtEntry && districtEntry.localities.some(
      (item) => item.slug === localityParam
    )
      ? localityParam
      : "";

  const categorySet = categorySubtreeSlugs(categories, category.slug) ?? [
    category.slug,
  ];

  const results = filterProductList(allProducts, {
    q,
    city: city || undefined,
    district: district || undefined,
    locality: locality || undefined,
    sort: isSortOption(sortParam) ? sortParam : undefined,
    categorySet,
  });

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
            <Link href="/" className="hover:text-primary">
              Home
            </Link>
            <span className="mx-2">/</span>
            <Link href="/categories" className="hover:text-primary">
              Categories
            </Link>
            {parentCategory ? (
              <>
                <span className="mx-2">/</span>
                <Link
                  href={`/categories/${parentCategory.slug}`}
                  className="hover:text-primary"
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
            <span className="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold text-primary-dark">
              {results.length} {results.length === 1 ? "listing" : "listings"}
            </span>
          </div>
          {subcategories.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {subcategories.map((child) => (
                <Link
                  key={child.slug}
                  href={`/categories/${child.slug}`}
                  className="rounded-full border border-border bg-gray-50 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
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

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">
            Showing{" "}
            <span className="font-semibold text-foreground">
              {results.length}
            </span>{" "}
            {results.length === 1 ? "listing" : "listings"} in {category.name}
            {q ? <> matching &ldquo;{q}&rdquo;</> : null}
          </p>
          <Link
            href="/categories"
            className="text-sm font-medium text-primary transition-colors hover:text-primary-dark"
          >
            ← All categories
          </Link>
        </div>

        {results.length > 0 ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
            {results.map((product, index) => (
              <ProductCard key={product.slug} product={product} index={index} />
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-dashed border-border bg-white px-6 py-16 text-center">
            <h2 className="text-lg font-semibold">
              No {category.name.toLowerCase()} listings match your filters
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              Try a different search term or view every listing in this
              category.
            </p>
            <Link
              href={`/categories/${category.slug}`}
              className="mt-6 inline-block rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark"
            >
              Clear filters
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
