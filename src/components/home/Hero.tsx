"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

type HeroDistrict = {
  slug: string;
  name: string;
  localities: { slug: string; name: string }[];
};

const popularSearches = [
  { label: "Phones", href: "/products?q=phone" },
  { label: "Cars", href: "/products?q=car" },
  { label: "Apartments", href: "/products?q=apartment" },
  { label: "Laptops", href: "/products?q=laptop" },
  { label: "Furniture", href: "/products?q=furniture" },
];

export default function Hero({ districts }: { districts: HeroDistrict[] }) {
  const [district, setDistrict] = useState("");
  const [locality, setLocality] = useState("");
  const router = useRouter();
  const selectedDistrict = districts.find((item) => item.slug === district);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const query = String(formData.get("q") ?? "").trim();
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (district) params.set("district", district);
    if (district && locality) params.set("locality", locality);
    const queryString = params.toString();
    router.push(queryString ? `/products?${queryString}` : "/products");
  }

  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
      <div className="absolute inset-0 opacity-10">
        <div className="absolute -right-20 -top-20 h-80 w-80 rounded-full bg-white" />
        <div className="absolute -bottom-10 -left-10 h-60 w-60 rounded-full bg-white" />
      </div>

      <div className="relative mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-10 lg:px-8 lg:py-12">
        <div className="mx-auto max-w-3xl text-center">
          <h1 className="mx-auto max-w-2xl text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-4xl lg:text-5xl">
            Buy &amp; Sell Anything in Sierra Leone
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-foreground sm:mt-3 sm:text-xl">
            The trusted marketplace for electronics, vehicles, property, fashion
            and more. Connect with buyers and sellers near you.
          </p>

          <form
            onSubmit={handleSearch}
            role="search"
            className="mt-4 rounded-xl bg-white p-2 shadow-lg sm:mt-6 sm:p-3"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
              <div className="relative flex-1">
                <svg
                  className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
                <input
                  type="search"
                  name="q"
                  placeholder="What are you looking for?"
                  aria-label="Search products"
                  className="w-full rounded-xl border border-border py-2.5 pl-11 pr-4 text-sm outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark sm:py-3 sm:text-base"
                />
              </div>
              <select
                value={district}
                onChange={(e) => {
                  setDistrict(e.target.value);
                  setLocality("");
                }}
                aria-label="Filter by district"
                className="rounded-xl border border-border px-4 py-2.5 text-sm outline-none focus:border-primary-dark sm:w-44 sm:py-3 sm:text-base"
              >
                <option value="">All Sierra Leone</option>
                {districts.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.name} District
                  </option>
                ))}
              </select>
              <select
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                disabled={!selectedDistrict}
                aria-label="Filter by town or community"
                className="rounded-xl border border-border px-4 py-2.5 text-sm outline-none focus:border-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted sm:w-44 sm:py-3 sm:text-base"
              >
                <option value="">
                  {selectedDistrict
                    ? `All of ${selectedDistrict.name}`
                    : "All localities"}
                </option>
                {selectedDistrict?.localities.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover sm:min-h-12 sm:py-3 sm:text-base"
              >
                Search
              </button>
            </div>
          </form>

          <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 sm:mt-4 sm:gap-2">
            <span className="text-xs font-medium text-foreground sm:text-sm">Popular:</span>
            {popularSearches.map((term) => (
              <Link
                key={term.label}
                href={term.href}
                className="inline-flex min-h-9 items-center rounded-full bg-white/40 px-3 py-1.5 text-xs font-medium text-foreground backdrop-blur transition-colors hover:bg-white/60 sm:min-h-10 sm:px-4 sm:py-2 sm:text-sm"
              >
                {term.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
