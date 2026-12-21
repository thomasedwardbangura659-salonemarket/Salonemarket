import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import AdvertisementCard from "@/components/advertisements/AdvertisementCard";
import Pagination from "@/components/Pagination";
import {
  ADVERTISEMENTS_PAGE_SIZE,
  getPublicAdvertisements,
} from "@/lib/advertisements-data";
import { sanitizeSearchTerm } from "@/lib/db-errors";
import { getPublicCategories } from "@/lib/marketplace";
import { getRotationSeed } from "@/lib/rotation-server";

export const metadata: Metadata = {
  title: "Advertisements & Flyers — CTMarket",
  description:
    "See houses for rent, jobs, services, events, business promotions and flyers posted by people across Sierra Leone. Any logged-in user can post an advertisement for free.",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function AdvertisementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = sanitizeSearchTerm(firstParam(params.q), 80);
  const categoryParam = firstParam(params.category);
  const pageParam = Number.parseInt(firstParam(params.page), 10);
  const page = Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;

  const rotationSeed = await getRotationSeed();
  const [categories, result] = await Promise.all([
    getPublicCategories(),
    getPublicAdvertisements({
      q,
      categorySlug: categoryParam || undefined,
      page,
      limit: ADVERTISEMENTS_PAGE_SIZE,
      rotationSeed,
    }),
  ]);
  const topLevel = categories.filter((item) => item.parentSlug === null);
  const category = topLevel.find((item) => item.slug === categoryParam);
  const totalPages = Math.max(1, Math.ceil(result.total / ADVERTISEMENTS_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  function hrefFor(options: { q?: string; category?: string; page?: number }) {
    const query = new URLSearchParams();
    if (options.q) query.set("q", options.q);
    if (options.category) query.set("category", options.category);
    if (options.page && options.page > 1) query.set("page", String(options.page));
    const qs = query.toString();
    return qs ? `/advertisements?${qs}` : "/advertisements";
  }

  return (
    <div className="bg-gray-50">
      <section className="border-b border-border bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
          <nav aria-label="Breadcrumb" className="text-xs text-foreground/80">
            <Link href="/" className="hover:underline">
              Home
            </Link>
            <span className="mx-2">/</span>
            <span>Advertisements</span>
          </nav>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                Advertisements &amp; Flyers
              </h1>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-foreground">
                Houses for rent, land for sale, jobs, services, events, business
                promotions and flyers from people across Sierra Leone. Any
                logged-in account can post an advertisement — no seller account
                needed.
              </p>
            </div>
            <Link
              href="/advertisements/new"
              className="inline-flex min-h-13 items-center justify-center rounded-xl bg-white px-6 py-3 text-base font-bold text-primary-text shadow-sm transition-colors hover:bg-primary-light"
            >
              + Post an Advertisement
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <form method="get" className="flex flex-wrap gap-2" role="search">
          {categoryParam ? (
            <input type="hidden" name="category" value={categoryParam} />
          ) : null}
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Search advertisements: house for rent, job, electrician…"
            aria-label="Search advertisements"
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-border bg-white px-4 py-3 text-base outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
          />
          <button
            type="submit"
            className="min-h-12 rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Search
          </button>
        </form>

        <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          <Link
            href={hrefFor({ q, page: 1 })}
            aria-current={!categoryParam ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
              !categoryParam
                ? "border-primary bg-primary-light text-primary-text"
                : "border-border bg-white text-muted hover:border-primary/40 hover:text-primary-text-hover"
            }`}
          >
            All
          </Link>
          {topLevel.map((item) => {
            const active = item.slug === categoryParam;
            return (
              <Link
                key={item.slug}
                href={hrefFor({ q, category: item.slug, page: 1 })}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary-light text-primary-text"
                    : "border-border bg-white text-muted hover:border-primary/40 hover:text-primary-text-hover"
                }`}
              >
                {item.name}
              </Link>
            );
          })}
        </div>

        {result.unavailable ? (
          <div className="mt-6">
            <FormAlert tone="warning">
              Advertisements are not available right now. Please try again
              later.
            </FormAlert>
          </div>
        ) : (
          <>
            <p className="mt-6 text-base text-muted">
              <span className="font-bold text-foreground">{result.total}</span>{" "}
              {result.total === 1 ? "advertisement" : "advertisements"}
              {q ? <> matching &ldquo;{q}&rdquo;</> : null}
              {category ? <> in {category.name}</> : null}
            </p>

            {result.items.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-border bg-white px-6 py-14 text-center">
                <h2 className="text-xl font-bold">No advertisements yet</h2>
                <p className="mx-auto mt-2 max-w-md text-base text-muted">
                  {q || categoryParam
                    ? "No advertisements match this search. Try different words or see all advertisements."
                    : "Be the first to post an advertisement or flyer. It only takes a minute."}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <Link
                    href="/advertisements/new"
                    className="inline-flex min-h-12 items-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
                  >
                    + Post an Advertisement
                  </Link>
                  {q || categoryParam ? (
                    <Link
                      href="/advertisements"
                      className="inline-flex min-h-12 items-center rounded-xl border border-border bg-white px-6 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary/40"
                    >
                      See all advertisements
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {result.items.map((ad) => (
                  <AdvertisementCard key={ad.id} ad={ad} />
                ))}
              </div>
            )}

            <Pagination
              page={currentPage}
              totalPages={totalPages}
              buildHref={(target) =>
                hrefFor({ q, category: categoryParam || undefined, page: target })
              }
              className="mt-8"
            />
          </>
        )}
      </div>
    </div>
  );
}
