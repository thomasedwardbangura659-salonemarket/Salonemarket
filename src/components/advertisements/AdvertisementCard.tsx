/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import {
  advertisementExpiryMessage,
  effectiveAdvertisementStatus,
} from "@/lib/advertisements";
import type { AdvertisementView } from "@/lib/advertisements-data";

export default function AdvertisementCard({
  ad,
  compact = false,
}: {
  ad: AdvertisementView;
  compact?: boolean;
}) {
  const status = effectiveAdvertisementStatus(ad);
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-white transition-shadow hover:shadow-md">
      <Link
        href={`/advertisements/${ad.id}`}
        className="block bg-gray-100"
        tabIndex={-1}
        aria-hidden="true"
      >
        {ad.imageUrl ? (
          <img
            src={ad.imageUrl}
            alt={`${ad.title} flyer`}
            loading="lazy"
            className={`w-full object-cover ${
              compact ? "aspect-[4/3]" : "aspect-[4/3] sm:aspect-[16/10]"
            }`}
          />
        ) : (
          <div className="flex aspect-[4/3] w-full items-center justify-center text-sm font-semibold text-muted">
            Advertisement picture
          </div>
        )}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary-text">
          {ad.categoryName}
          {ad.subcategoryName ? ` · ${ad.subcategoryName}` : ""}
        </p>
        <h3 className="mt-1 text-lg font-bold leading-snug">
          <Link
            href={`/advertisements/${ad.id}`}
            className="hover:text-primary-text-hover"
          >
            {ad.title}
          </Link>
        </h3>
        <p className="mt-1 text-sm text-muted">
          📍 {ad.locationLabel}
          {ad.area ? ` · ${ad.area}` : ""}
        </p>
        {!compact ? (
          <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted">
            {ad.description}
          </p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <a
            href={`tel:${ad.contact_phone.replace(/[^+0-9]/g, "")}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            📞 Call {ad.contact_phone}
          </a>
          <Link
            href={`/advertisements/${ad.id}`}
            className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
          >
            See more →
          </Link>
        </div>
        {!compact && status === "published" ? (
          <p className="mt-2 text-xs text-muted">
            {advertisementExpiryMessage(ad)}
          </p>
        ) : null}
      </div>
    </article>
  );
}
