import Link from "next/link";
import BrandMark from "@/components/layout/BrandMark";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6 lg:px-8">
      <BrandMark className="mx-auto mb-6 h-14 w-auto" priority />
      <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
        Error 404
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
        Page not found
      </h1>
      <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
        The page you are looking for does not exist or may have been moved.
      </p>
      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Back home
        </Link>
        <Link
          href="/products"
          className="rounded-lg border border-border px-6 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
        >
          Browse listings
        </Link>
      </div>
    </div>
  );
}
