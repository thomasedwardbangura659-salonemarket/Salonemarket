"use client";

/* eslint-disable @next/next/no-img-element */

import { useState } from "react";

export default function ProductGallery({
  photos,
  alt,
}: {
  photos: string[];
  alt: string;
}) {
  const [active, setActive] = useState(0);
  const fallback = photos[0];
  const safeActive =
    active >= 0 && active < photos.length ? active : 0;
  const current = photos[safeActive] ?? fallback;
  if (!current) return null;

  return (
    <div>
      <div className="overflow-hidden rounded-2xl border border-border bg-gray-100">
        <img
          src={current}
          alt={alt}
          className="aspect-[4/3] w-full object-cover"
        />
      </div>
      {photos.length > 1 ? (
        <div
          className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6"
          role="group"
          aria-label="Listing photos"
        >
          {photos.map((url, index) => (
            <button
              key={url}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`Show photo ${index + 1} of ${photos.length}`}
              aria-pressed={index === safeActive}
              className={`overflow-hidden rounded-lg border-2 transition-colors ${
                index === safeActive
                  ? "border-primary"
                  : "border-transparent hover:border-primary/40"
              }`}
            >
              <img
                src={url}
                alt=""
                loading="lazy"
                className="aspect-square w-full object-cover"
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
