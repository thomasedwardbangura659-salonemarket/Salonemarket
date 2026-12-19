import Image from "next/image";
import Link from "next/link";
import { categoryPhoto } from "@/data/sample-photos";
import { getPublicCategories, topLevelCategories } from "@/lib/marketplace";

const fallbackPhoto = "/catalog/categories/other.webp";

export default async function CategoryGrid() {
  const categories = topLevelCategories(await getPublicCategories());

  return (
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Browse Categories
          </h2>
          <p className="mt-1 text-sm text-muted">
            Shop real products and services from sellers across Sierra Leone.
          </p>
        </div>
        <Link
          href="/categories"
          className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary-text transition-colors hover:text-primary-text-hover"
        >
          View all →
        </Link>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {categories.map((cat, i) => {
          const photo = categoryPhoto(cat.slug) ?? fallbackPhoto;
          return (
            <Link
              key={cat.slug}
              href={`/categories/${cat.slug}`}
              style={{ animationDelay: `${Math.min(i, 12) * 45}ms` }}
              className="group animate-rise relative flex aspect-[4/3] flex-col justify-end overflow-hidden rounded-2xl border border-border bg-gray-900 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-xl hover:shadow-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-dark"
            >
              <Image
                src={photo}
                alt={`${cat.name} — product photograph`}
                fill
                quality={72}
                sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px"
                className="object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent"
              />
              <span className="relative p-3.5 sm:p-4">
                <span className="block text-sm font-bold leading-tight text-white drop-shadow-sm sm:text-base">
                  {cat.name}
                </span>
                <span className="mt-1 hidden text-xs leading-snug text-white/80 sm:block">
                  {cat.tagline || "Browse products"}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
