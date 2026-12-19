import type { Metadata } from "next";
import Link from "next/link";
import {
  childrenOfCategory,
  countProductsForCategory,
  getListingCategoryCounts,
  getPublicCategories,
  getSampleProducts,
  topLevelCategories,
} from "@/lib/marketplace";

export const metadata: Metadata = {
  title: "Categories — CTMarket",
  description:
    "Browse every category on CTMarket: food and groceries, clothing and fashion, electronics, phones, vehicles, property, agriculture, building materials, services and more.",
};

export default async function CategoriesPage() {
  const [categories, samples, listingCounts] = await Promise.all([
    getPublicCategories(),
    getSampleProducts(),
    getListingCategoryCounts(),
  ]);
  const topLevel = topLevelCategories(categories);

  return (
    <div className="bg-gray-50">
      <section className="border-b border-border bg-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <nav aria-label="Breadcrumb" className="text-xs text-muted">
            <Link href="/" className="hover:text-primary-text-hover">
              Home
            </Link>
            <span className="mx-2">/</span>
            <span className="text-foreground">Categories</span>
          </nav>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
            Browse Categories
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
            Find what you need across {topLevel.length} categories, with
            subcategories to narrow your search. Listings include live posts
            from approved sellers and sample data for demonstration.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {topLevel.map((category, index) => {
            const liveCount = category.id
              ? (listingCounts.counts.get(category.id) ?? 0)
              : 0;
            const count =
              countProductsForCategory(samples, category, categories) +
              liveCount;
            const children = childrenOfCategory(categories, category.slug);
            return (
              <article
                key={category.slug}
                style={{ animationDelay: `${index * 50}ms` }}
                className="group animate-rise flex flex-col overflow-hidden rounded-xl border border-border bg-white transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lg hover:shadow-primary/10"
              >
                <Link
                  href={`/categories/${category.slug}`}
                  className="flex flex-1 flex-col p-5"
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-primary-text">
                    {count} {count === 1 ? "listing" : "listings"}
                  </span>
                  <h2 className="mt-2 text-lg font-semibold text-foreground transition-colors group-hover:text-primary-text-hover">
                    {category.name}
                  </h2>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-muted">
                    {category.description ||
                      category.tagline ||
                      "Browse listings in this category."}
                  </p>
                  <span className="mt-4 text-sm font-medium text-primary-text transition-transform duration-300 group-hover:translate-x-1">
                    View listings →
                  </span>
                </Link>
                {children.length > 0 ? (
                  <div className="border-t border-border bg-gray-50/60 px-5 py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                      Subcategories
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {children.map((child) => (
                        <Link
                          key={child.slug}
                          href={`/categories/${child.slug}`}
                          className="inline-flex min-h-11 items-center rounded-full border border-border bg-white px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                        >
                          {child.name}
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>

        <div className="mt-10 rounded-xl border border-border bg-white px-6 py-8 text-center">
          <h2 className="text-lg font-semibold">Looking for something else?</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Search every listing at once or see the most popular ads first.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/products"
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              Browse all products
            </Link>
            <Link
              href="/products?featured=true"
              className="rounded-lg border border-border px-6 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Featured ads
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
