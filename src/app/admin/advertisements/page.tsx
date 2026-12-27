/* eslint-disable @next/next/no-img-element */

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import Pagination from "@/components/Pagination";
import {
  advertisementImagePublicUrl,
  isAdvertisementVideoPath,
  advertisementStatusMeta,
  effectiveAdvertisementStatus,
  formatAdvertisementDate,
  type AdvertisementRecord,
} from "@/lib/advertisements";
import {
  isMissingColumnError,
  isMissingRelationError,
  sanitizeSearchTerm,
} from "@/lib/db-errors";
import { requireAdminPermission } from "@/lib/admin-permissions";
import {
  formatDirectoryLocation,
  getLocationDirectory,
  getPublicCategories,
} from "@/lib/marketplace";
import { moderateAdvertisementAction } from "../actions";

export const metadata: Metadata = {
  title: "Advertisements — Founder Admin",
  description: "Review and moderate CTMarket advertisements and flyers.",
};

const PAGE_SIZE = 20;

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "published", label: "Live" },
  { value: "paused", label: "Paused" },
  { value: "expired", label: "Expired" },
  { value: "removed", label: "Removed" },
];

const VALID_FILTERS = ["published", "paused", "expired", "removed"];

const MODERATED_MESSAGES: Record<string, string> = {
  published: "Advertisement published. It is now visible on the public Advertisements page.",
  paused: "Advertisement paused. Advertisers can see it in My Advertisements but the public cannot.",
  removed: "Advertisement removed. The advertiser can see the moderation note in My Advertisements.",
};

const ERROR_MESSAGES: Record<string, string> = {
  unauthorised: "You do not have permission to moderate advertisements.",
  invalid:
    "That request was invalid. Check the note is under 500 characters and try again.",
  "not-found": "That advertisement could not be found.",
  migration:
    "Advertisement moderation is not available yet. Apply supabase/migrations/20261218120000_advertisements.sql.",
  unknown: "The change could not be saved. Please try again.",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanTerm(value: string | string[] | undefined): string {
  return sanitizeSearchTerm(firstParam(value), 80);
}

function adsHref(status: string, term: string, page: number): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (term) params.set("q", term);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/advertisements?${query}` : "/admin/advertisements";
}

export default async function AdminAdvertisementsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const access = await requireAdminPermission("advertisement_moderation");
  const { supabase } = access;
  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);

  const statusParam = firstParam(params.status);
  const status = VALID_FILTERS.includes(statusParam) ? statusParam : "";
  const term = cleanTerm(params.q);
  const moderated = firstParam(params.moderated);
  const errorParam = firstParam(params.error);
  const pageParam = Number.parseInt(firstParam(params.page), 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
  const from = (requestedPage - 1) * PAGE_SIZE;

  let query = supabase
    .from("advertisements")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + PAGE_SIZE - 1);

  const nowIso = new Date().toISOString();
  if (status === "expired") {
    query = query.lte("expires_at", nowIso).neq("status", "removed");
  } else if (status === "published") {
    query = query.eq("status", "published").gt("expires_at", nowIso);
  } else if (status) {
    query = query.eq("status", status);
  }
  if (term) {
    query = query.or(
      `title.ilike.%${term}%,contact_phone.ilike.%${term}%,contact_other.ilike.%${term}%,area.ilike.%${term}%`
    );
  }

  const result = await query;
  const loadError = result.error;
  const adsMissing =
    isMissingRelationError(loadError?.code) ||
    isMissingColumnError(loadError?.code);
  const loadFailed = Boolean(loadError) && !adsMissing;

  const total = result.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total > 0 && requestedPage > totalPages) {
    redirect(adsHref(status, term, totalPages));
  }
  const page = Math.min(requestedPage, totalPages);
  const ads = (result.data ?? []) as AdvertisementRecord[];

  const categoryById = new Map(
    categories
      .filter((item) => item.id)
      .map((item) => [item.id as string, item])
  );

  const advertiserById = new Map<string, { full_name: string; email: string }>();
  if (ads.length > 0) {
    const userIds = [...new Set(ads.map((ad) => ad.user_id))];
    const { data: advertisers } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", userIds);
    for (const advertiser of (advertisers ?? []) as {
      id: string;
      full_name: string;
      email: string;
    }[]) {
      advertiserById.set(advertiser.id, advertiser);
    }
  }

  const canOpenAccounts = access.hasAny([
    "buyer_account_management",
    "seller_account_management",
  ]);

  return (
    <div className="space-y-4">
      {moderated && MODERATED_MESSAGES[moderated] ? (
        <FormAlert tone="success">{MODERATED_MESSAGES[moderated]}</FormAlert>
      ) : null}
      {errorParam ? (
        <FormAlert tone="error">
          {ERROR_MESSAGES[errorParam] ?? ERROR_MESSAGES.unknown}
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Advertisements</h2>
            <p className="mt-1 text-sm text-muted">
              Review flyers, posters and announcements posted by any logged-in
              user. Publish, pause or remove them. Moderation notes are shown
              to the advertiser in My Advertisements.
            </p>
          </div>
          <p className="text-sm text-muted">
            {total} {total === 1 ? "advertisement" : "advertisements"}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((filter) => {
            const active = filter.value === status;
            return (
              <Link
                key={filter.value || "all"}
                href={adsHref(filter.value, term, 1)}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-9 items-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary-light text-primary-text"
                    : "border-border bg-white text-muted hover:border-primary/40 hover:text-primary-text-hover"
                }`}
              >
                {filter.label}
              </Link>
            );
          })}
        </div>

        <form method="get" className="mt-3 flex flex-wrap gap-2">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={term}
            placeholder="Search title, phone or area"
            aria-label="Search advertisements"
            className="min-w-0 flex-1 rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          />
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            Search
          </button>
          {term || status ? (
            <Link
              href="/admin/advertisements"
              className="inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </section>

      {adsMissing ? (
        <FormAlert tone="warning">
          Advertisements are not set up yet. Apply{" "}
          <code className="font-mono text-xs">
            supabase/migrations/20261218120000_advertisements.sql
          </code>{" "}
          before moderating advertisements.
        </FormAlert>
      ) : loadFailed ? (
        <FormAlert tone="error">
          Advertisements could not be loaded right now. Refresh the page to try
          again.
        </FormAlert>
      ) : ads.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">No advertisements found</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {term || status
              ? "No advertisements match these filters."
              : "Advertisements posted by logged-in users will appear here."}
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {ads.map((ad) => {
              const effective = effectiveAdvertisementStatus(ad);
              const badge = advertisementStatusMeta(effective);
              const categoryLabel = ad.category_id
                ? categoryById.get(ad.category_id)?.name ?? "Advertisement"
                : "Advertisement";
              const subcategoryLabel = ad.subcategory_id
                ? categoryById.get(ad.subcategory_id)?.name
                : null;
              const location = ad.district_id && ad.locality_id
                ? formatDirectoryLocation(directory, ad.district_id, ad.locality_id, "Sierra Leone")
                : "Sierra Leone";
              const imageUrl = advertisementImagePublicUrl(ad.image_path);
              const note = ad.moderation_note?.trim();
              const advertiser = advertiserById.get(ad.user_id);

              return (
                <article
                  key={ad.id}
                  className="rounded-xl border border-border bg-white p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {imageUrl ? (
                        <a
                          href={imageUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="block shrink-0 overflow-hidden rounded-lg border border-border"
                        >
                          {isAdvertisementVideoPath(ad.image_path) ? <video src={imageUrl} controls playsInline className="h-20 w-20 bg-black object-cover sm:h-24 sm:w-24" /> : <img src={imageUrl} alt={`Advertisement media for ${ad.title}`} loading="lazy" className="h-20 w-20 object-cover sm:h-24 sm:w-24" />}
                        </a>
                      ) : (
                        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-dashed border-border bg-gray-50 px-1 text-center text-[10px] font-semibold uppercase tracking-wide text-muted">
                          No picture
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                          {categoryLabel}
                          {subcategoryLabel ? ` · ${subcategoryLabel}` : ""}
                        </p>
                        <h3 className="mt-0.5 text-base font-semibold">
                          {effective === "published" ? (
                            <Link
                              href={`/advertisements/${ad.id}`}
                              className="hover:text-primary-text-hover"
                            >
                              {ad.title}
                            </Link>
                          ) : (
                            ad.title
                          )}
                        </h3>
                        <p className="mt-0.5 text-xs text-muted">
                          {location}
                          {ad.area?.trim() ? ` · ${ad.area.trim()}` : ""} ·
                          Phone: {ad.contact_phone}
                          {ad.contact_other ? ` · ${ad.contact_other}` : ""}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          Posted {formatAdvertisementDate(ad.created_at)} ·
                          Expires {formatAdvertisementDate(ad.expires_at)}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          Advertiser:{" "}
                          {advertiser ? (
                            canOpenAccounts ? (
                              <Link
                                href={`/admin/accounts?q=${encodeURIComponent(
                                  advertiser.email
                                )}`}
                                className="font-medium text-foreground hover:text-primary-text-hover"
                              >
                                {advertiser.full_name} ({advertiser.email})
                              </Link>
                            ) : (
                              <span className="font-medium text-foreground">
                                {advertiser.full_name} ({advertiser.email})
                              </span>
                            )
                          ) : (
                            <span className="font-mono">{ad.user_id}</span>
                          )}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  <p className="mt-3 rounded-lg border border-border bg-gray-50 px-3 py-2 text-xs leading-relaxed text-foreground">
                    {ad.description}
                  </p>

                  {note || ad.moderated_at ? (
                    <div className="mt-3 rounded-lg border border-border bg-gray-50 px-3 py-2 text-xs leading-relaxed text-foreground">
                      {note ? (
                        <p>
                          <span className="font-semibold">
                            Last moderation note:
                          </span>{" "}
                          {note}
                        </p>
                      ) : null}
                      {ad.moderated_at ? (
                        <p className="mt-1 text-muted">
                          Last moderated {formatAdvertisementDate(ad.moderated_at)}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <form
                    action={moderateAdvertisementAction}
                    className="mt-4 space-y-2 border-t border-border pt-3"
                  >
                    <input type="hidden" name="adId" value={ad.id} />
                    <input type="hidden" name="returnStatus" value={status} />
                    <input type="hidden" name="returnQuery" value={term} />
                    <input
                      type="hidden"
                      name="returnPage"
                      value={String(page)}
                    />
                    <label
                      htmlFor={`ad-note-${ad.id}`}
                      className="block text-xs font-medium text-muted"
                    >
                      Moderation note (optional, shown to the advertiser)
                    </label>
                    <textarea
                      id={`ad-note-${ad.id}`}
                      name="note"
                      rows={2}
                      maxLength={500}
                      defaultValue={ad.moderation_note ?? ""}
                      placeholder="Explain why the advertisement is being changed."
                      className="w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-xs outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
                    />
                    <div className="flex flex-wrap gap-2">
                      {ad.status !== "published" || effective === "expired" ? (
                        <button
                          type="submit"
                          name="decision"
                          value="published"
                          className="inline-flex min-h-10 items-center rounded-lg border border-primary bg-primary px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary-hover"
                        >
                          Publish
                        </button>
                      ) : null}
                      {ad.status === "published" && effective === "published" ? (
                        <button
                          type="submit"
                          name="decision"
                          value="paused"
                          className="inline-flex min-h-10 items-center rounded-lg border border-border bg-white px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                        >
                          Pause
                        </button>
                      ) : null}
                      {ad.status !== "removed" ? (
                        <button
                          type="submit"
                          name="decision"
                          value="removed"
                          className="inline-flex min-h-10 items-center rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </form>
                </article>
              );
            })}
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            buildHref={(target) => adsHref(status, term, target)}
          />
        </>
      )}
    </div>
  );
}
