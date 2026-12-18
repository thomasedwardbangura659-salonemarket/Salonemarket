"use client";

import Link from "next/link";
import BrandMark from "@/components/layout/BrandMark";
import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-gray-50 px-4 py-16">
      <div className="w-full max-w-md rounded-xl border border-border bg-white p-6 text-center">
        <BrandMark className="mx-auto mb-4 h-12 w-auto" />
        <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
          Something went wrong
        </p>
        <h1 className="mt-2 text-xl font-bold tracking-tight">
          This page could not be loaded
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          The marketplace hit an unexpected error. Try again, or head back to
          browse listings while we look into it.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
          >
            Try again
          </button>
          <Link
            href="/products"
            className="rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            Browse listings
          </Link>
        </div>
      </div>
    </div>
  );
}
