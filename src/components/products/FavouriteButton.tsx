"use client";

import { usePathname, useRouter } from "next/navigation";
import { useFavourites } from "@/components/products/FavouritesProvider";

type FavouriteButtonProps = {
  listingId: string;
  productName: string;
  variant?: "card" | "detail";
  className?: string;
};

export default function FavouriteButton({
  listingId,
  productName,
  variant = "card",
  className = "",
}: FavouriteButtonProps) {
  const { authenticated, ids, pendingIds, toggle } = useFavourites();
  const router = useRouter();
  const pathname = usePathname();

  const saved = ids.has(listingId);
  const pending = pendingIds.has(listingId);
  const label = saved
    ? `Remove ${productName} from favourites`
    : `Save ${productName} to favourites`;

  async function handleClick() {
    if (!authenticated) {
      const next =
        pathname && pathname.startsWith("/") ? pathname : "/";
      router.push(`/login?next=${encodeURIComponent(next)}`);
      return;
    }
    await toggle(listingId, productName);
  }

  const heart = (
    <svg
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill={saved ? "currentColor" : "none"}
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
  );

  if (variant === "detail") {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={pending}
        aria-pressed={saved}
        aria-label={label}
        className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border px-6 py-3 text-base font-semibold transition-colors disabled:cursor-wait disabled:opacity-70 sm:w-auto ${
          saved
            ? "border-primary/50 bg-primary-light text-primary-text"
            : "border-border bg-white text-foreground hover:border-primary/40 hover:text-primary-text-hover"
        } ${className}`}
      >
        {heart}
        {pending
          ? "Updating…"
          : saved
            ? "Saved to favourites"
            : "Save to favourites"}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={pending}
      aria-pressed={saved}
      aria-label={label}
      title={saved ? "Saved to favourites" : "Save to favourites"}
      className={`absolute z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border shadow-sm backdrop-blur transition-colors disabled:cursor-wait disabled:opacity-70 ${
        saved
          ? "border-primary/50 bg-primary-light text-primary-text"
          : "border-border bg-white/95 text-foreground hover:border-primary/40 hover:text-primary-text-hover"
      } ${className}`}
    >
      {pending ? (
        <span className="h-4 w-4 animate-pulse rounded-full bg-current" aria-hidden="true" />
      ) : (
        heart
      )}
    </button>
  );
}
