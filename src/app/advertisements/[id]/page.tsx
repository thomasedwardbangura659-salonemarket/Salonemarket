/* eslint-disable @next/next/no-img-element */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatAccountDate } from "@/lib/account-types";
import {
  advertisementExpiryMessage,
  effectiveAdvertisementStatus,
} from "@/lib/advertisements";
import { getPublicAdvertisementById } from "@/lib/advertisements-data";
import { isUuid } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Advertisement — CTMarket",
  description: "View an advertisement or flyer posted on CTMarket.",
};

export default async function AdvertisementDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ad = await getPublicAdvertisementById(id);
  if (!ad) notFound();

  const status = effectiveAdvertisementStatus(ad);
  if (status !== "published") notFound();

  const dialNumber = ad.contact_phone.replace(/[^+0-9]/g, "");

  return (
    <div className="bg-gray-50">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link href="/advertisements" className="hover:text-primary-text-hover">
            ← All advertisements
          </Link>
        </nav>

        <article className="mt-4 overflow-hidden rounded-2xl border border-border bg-white">
          {ad.imageUrl ? (
            <img
              src={ad.imageUrl}
              alt={`${ad.title} flyer`}
              className="max-h-[32rem] w-full bg-gray-100 object-contain"
            />
          ) : null}
          <div className="p-5 sm:p-8">
            <p className="text-sm font-bold uppercase tracking-wide text-primary-text">
              {ad.categoryName}
              {ad.subcategoryName ? ` · ${ad.subcategoryName}` : ""}
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">{ad.title}</h1>
            <p className="mt-2 text-lg text-muted">
              📍 {ad.locationLabel}
              {ad.area ? ` · ${ad.area}` : ""}
            </p>

            <p className="mt-5 whitespace-pre-line text-lg leading-relaxed text-foreground">
              {ad.description}
            </p>

            <div className="mt-6 rounded-2xl border border-border bg-gray-50 p-4 sm:p-5">
              <h2 className="text-lg font-bold">Contact the advertiser</h2>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <a
                  href={`tel:${dialNumber}`}
                  className="inline-flex min-h-13 items-center gap-2 rounded-xl bg-primary px-6 py-3 text-lg font-bold text-foreground transition-colors hover:bg-primary-hover"
                >
                  📞 Call {ad.contact_phone}
                </a>
                {ad.contact_other ? (
                  <span className="text-base text-foreground">
                    {ad.contact_other}
                  </span>
                ) : null}
              </div>
              <p className="mt-3 text-sm text-muted">
                Posted {formatAccountDate(ad.created_at)} ·{" "}
                {advertisementExpiryMessage(ad)}
              </p>
            </div>

            <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
              Stay safe: meet in a public place, check items before paying and
              never send money to someone you have not met. CTMarket does not
              process payments for advertisements.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/advertisements/new"
                className="inline-flex min-h-12 items-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                + Post your own advertisement
              </Link>
              <Link
                href="/advertisements"
                className="inline-flex min-h-12 items-center rounded-xl border border-border bg-white px-6 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary/40"
              >
                See more advertisements
              </Link>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}
