"use client";

import Link from "next/link";
import ProductCard from "@/components/products/ProductCard";
import { useFavourites } from "@/components/products/FavouritesProvider";
import type { Product } from "@/data/catalog";

export default function FavouritesGrid({ products }: { products: Product[] }) {
  const { ids } = useFavourites();
  const visible = products.filter(
    (product) => product.listingId && ids.has(product.listingId)
  );

  if (visible.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-white px-6 py-12 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary-light text-primary-text">
          <svg
            className="h-7 w-7"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 20.5l-1.3-1.2C6 14.9 3 12.2 3 8.8 3 6.1 5.1 4 7.8 4c1.5 0 3 .7 4.2 1.9C13.2 4.7 14.7 4 16.2 4 19.1 4 21 6.1 21 8.8c0 3.4-3 6.1-7.7 10.5L12 20.5z"
            />
          </svg>
        </span>
        <h2 className="mt-4 text-base font-semibold">No favourites yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          Tap the heart on any product to save it here so you can find it
          again later.
        </p>
        <Link
          href="/products"
          className="mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
        >
          Browse products
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Saved products</h2>
          <p className="mt-1 text-sm text-muted">
            {visible.length} saved product{visible.length === 1 ? "" : "s"}.
            Tap the heart again to remove one.
          </p>
        </div>
        <Link
          href="/products"
          className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
        >
          Browse products
        </Link>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
        {visible.map((product, index) => (
          <ProductCard key={product.slug} product={product} index={index} />
        ))}
      </div>
    </div>
  );
}
