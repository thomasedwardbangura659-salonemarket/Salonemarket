"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent } from "react";
import { sortOptions } from "@/data/catalog";

type ToolbarCategory = {
  slug: string;
  name: string;
  parentSlug?: string | null;
};

type ToolbarDistrict = {
  slug: string;
  name: string;
  localities: { slug: string; name: string }[];
};

type ProductToolbarProps = {
  categories: ToolbarCategory[];
  locations: ToolbarDistrict[];
  showCategory?: boolean;
};

export default function ProductToolbar({
  categories,
  locations,
  showCategory = true,
}: ProductToolbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const currentQuery = searchParams.get("q") ?? "";
  const districtValue = searchParams.get("district") ?? "";
  const localityValue = searchParams.get("locality") ?? "";
  const selectedDistrict = locations.find(
    (district) => district.slug === districtValue
  );

  function apply(next: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("page");
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const queryString = params.toString();
    router.push(queryString ? `${pathname}?${queryString}` : pathname, {
      scroll: false,
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextQuery = String(formData.get("q") ?? "").trim();
    apply({ q: nextQuery || null });
  }

  const hasFilters = [
    "q",
    "category",
    "city",
    "district",
    "locality",
    "sort",
    "featured",
  ].some((key) => searchParams.get(key));

  const topLevel = categories.filter((category) => !category.parentSlug);
  const subcategories = categories.filter(
    (category) => Boolean(category.parentSlug)
  );

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-border bg-white p-3 shadow-sm sm:p-4"
      role="search"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <svg
            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
          <input
            key={currentQuery}
            type="search"
            name="q"
            defaultValue={currentQuery}
            placeholder="Search products — iPhone, Corolla, rice..."
            aria-label="Search products"
            className="w-full rounded-xl border border-border bg-gray-50 py-3 pl-10 pr-4 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          />
        </div>

        {showCategory ? (
          <select
            aria-label="Filter by category"
            value={searchParams.get("category") ?? ""}
            onChange={(event) =>
              apply({ category: event.target.value || null })
            }
            className="w-full rounded-xl border border-border bg-white px-4 py-3 text-base outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark lg:w-48"
          >
            <option value="">All categories</option>
            {topLevel.map((category) => (
              <option key={category.slug} value={category.slug}>
                {category.name}
              </option>
            ))}
            {subcategories.length > 0 ? (
              <optgroup label="Subcategories">
                {subcategories.map((category) => (
                  <option key={category.slug} value={category.slug}>
                    {category.parentSlug ? "— " : ""}
                    {category.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        ) : null}

        <select
          aria-label="Filter by district"
          value={districtValue}
          onChange={(event) =>
            apply({
              district: event.target.value || null,
              locality: null,
              city: null,
            })
          }
          className="w-full rounded-xl border border-border bg-white px-4 py-3 text-base outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark lg:w-44"
        >
          <option value="">All of Sierra Leone</option>
          {locations.map((district) => (
            <option key={district.slug} value={district.slug}>
              {district.name} District
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by town or community"
          value={selectedDistrict ? localityValue : ""}
          disabled={!selectedDistrict}
          onChange={(event) =>
            apply({ locality: event.target.value || null, city: null })
          }
          className="w-full rounded-xl border border-border bg-white px-4 py-3 text-base outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted lg:w-44"
        >
          <option value="">
            {selectedDistrict
              ? `All of ${selectedDistrict.name}`
              : "Select district first"}
          </option>
          {selectedDistrict?.localities.map((locality) => (
            <option key={locality.slug} value={locality.slug}>
              {locality.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort products"
          value={searchParams.get("sort") ?? "recommended"}
          onChange={(event) =>
            apply({
              sort:
                event.target.value === "recommended"
                  ? null
                  : event.target.value,
            })
          }
          className="w-full rounded-xl border border-border bg-white px-4 py-3 text-base outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark lg:w-48"
        >
          {sortOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        <button
          type="submit"
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
        >
          Search
        </button>
      </div>

      {hasFilters ? (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
          <span className="text-sm text-muted">Filters applied</span>
          <button
            type="button"
            onClick={() => router.push(pathname)}
            className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-primary-text hover:text-primary-text-hover"
          >
            Clear all filters
          </button>
        </div>
      ) : null}
    </form>
  );
}
