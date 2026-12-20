/* eslint-disable @next/next/no-img-element */

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import DeleteAdvertisementForm from "@/components/advertisements/DeleteAdvertisementForm";
import Pagination from "@/components/Pagination";
import {
  renewAdvertisementAction,
  setAdvertisementStatusAction,
} from "@/app/advertisements/actions";
import {
  ADVERTISEMENT_RENEWAL_OPTIONS,
  advertisementExpiryMessage,
  advertisementStatusMeta,
  effectiveAdvertisementStatus,
  formatAdvertisementDate,
} from "@/lib/advertisements";
import { getMyAdvertisements } from "@/lib/advertisements-data";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "My Advertisements — CTMarket",
  description: "Manage the advertisements you have posted on CTMarket.",
};

const PAGE_SIZE = 20;

const RENEWAL_LABELS: Record<number, string> = {
  7: "7 days",
  14: "14 days",
  30: "30 days (1 month)",
};

const ERROR_MESSAGES: Record<string, string> = {
  invalid: "That request was not valid. Please try again.",
  "not-found": "That advertisement could not be found.",
  removed: "This advertisement was removed by CTMarket and cannot be changed.",
  expired: "This advertisement has expired. Renew it to make it live again.",
  limit:
    "You already have 10 live advertisements. Pause or delete one before renewing this one.",
  migration:
    "Advertisements are not available right now. Please try again later.",
  renew: "The advertisement could not be renewed. Please try again.",
  delete: "The advertisement could not be deleted. Please try again.",
  pause: "The advertisement could not be paused. Please try again.",
  resume: "The advertisement could not be resumed. Please try again.",
  "moderation-paused":
    "This advertisement was paused by CTMarket staff and cannot be resumed here.",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function MyAdsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase, user } = await requireUser();
  const { items, unavailable } = await getMyAdvertisements(supabase, user.id);

  const pageParam = Number.parseInt(firstParam(params.page), 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  if (items.length > 0 && requestedPage > totalPages) {
    redirect(
      totalPages > 1
        ? `/account/my-ads?page=${totalPages}`
        : "/account/my-ads"
    );
  }
  const page = Math.min(requestedPage, totalPages);
  const pageItems = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const created = params.created === "1";
  const edited = params.edited === "1";
  const paused = params.paused === "1";
  const resumed = params.resumed === "1";
  const renewed = params.renewed === "1";
  const deleted = params.deleted === "1";
  const errorParam = firstParam(params.error);

  return (
    <div className="space-y-4">
      {created ? (
        <FormAlert tone="success">
          Your advertisement is live! People can now see it on the Advertisements
          page.
        </FormAlert>
      ) : null}
      {edited ? (
        <FormAlert tone="success">
          Your advertisement changes were saved.
        </FormAlert>
      ) : null}
      {paused ? (
        <FormAlert tone="info">
          Your advertisement is paused. People cannot see it until you resume
          it.
        </FormAlert>
      ) : null}
      {resumed ? (
        <FormAlert tone="success">
          Your advertisement is live again.
        </FormAlert>
      ) : null}
      {renewed ? (
        <FormAlert tone="success">
          Your advertisement was renewed and is live for longer.
        </FormAlert>
      ) : null}
      {deleted ? (
        <FormAlert tone="info">Your advertisement was deleted.</FormAlert>
      ) : null}
      {errorParam ? (
        <FormAlert tone="error">
          {ERROR_MESSAGES[errorParam] ??
            "Something went wrong. Please try again."}
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">My Advertisements</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Flyers, posters, announcements and promotions you posted. You can
              edit, pause, renew or delete them at any time. No seller account
              is needed.
            </p>
          </div>
          <Link
            href="/advertisements/new"
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            + Post an Advertisement
          </Link>
        </div>
      </section>

      {unavailable ? (
        <FormAlert tone="warning">
          Advertisements are not available right now. Please try again later.
        </FormAlert>
      ) : items.length === 0 ? (
        <section className="rounded-xl border border-border bg-white p-8 text-center">
          <h3 className="text-base font-semibold">No advertisements yet</h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
            Post a flyer or poster for a house for rent, a job vacancy, a
            service, an event, a special offer or anything else you want people
            to know about. You only need a normal account.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/advertisements/new"
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              + Post an Advertisement
            </Link>
            <Link
              href="/advertisements"
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-6 py-2.5 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              See advertisements
            </Link>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {pageItems.map((ad) => {
            const status = effectiveAdvertisementStatus(ad);
            const isPaused = status === "paused";
            const moderationPaused = isPaused && Boolean(ad.paused_by_moderation);
            const badge = moderationPaused
              ? {
                  label: "Paused by CTMarket",
                  className: "border-red-200 bg-red-50 text-red-700",
                }
              : advertisementStatusMeta(status);
            const note = ad.moderation_note?.trim();
            const canEdit = status !== "removed";
            const isLive = status === "published";
            const isExpired = status === "expired";
            return (
              <article
                key={ad.id}
                className="rounded-xl border border-border bg-white p-4 sm:p-5"
              >
                <div className="flex flex-col gap-4 sm:flex-row">
                  {ad.imageUrl ? (
                    isLive ? (
                      <Link
                        href={`/advertisements/${ad.id}`}
                        className="block shrink-0 overflow-hidden rounded-xl border border-border bg-gray-50 sm:w-44"
                      >
                        <img
                          src={ad.imageUrl}
                          alt={`Flyer for ${ad.title}`}
                          loading="lazy"
                          className="h-44 w-full object-cover sm:h-36"
                        />
                      </Link>
                    ) : (
                      <div className="shrink-0 overflow-hidden rounded-xl border border-border bg-gray-50 sm:w-44">
                        <img
                          src={ad.imageUrl}
                          alt={`Flyer for ${ad.title}`}
                          loading="lazy"
                          className="h-44 w-full object-cover sm:h-36"
                        />
                      </div>
                    )
                  ) : (
                    <div className="flex h-40 w-full shrink-0 items-center justify-center rounded-xl border border-dashed border-border bg-gray-50 text-sm text-muted sm:w-44">
                      No picture
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                          {ad.categoryName}
                          {ad.subcategoryName ? ` · ${ad.subcategoryName}` : ""}
                        </p>
                        <h3 className="mt-1 text-lg font-bold leading-snug">
                          {isLive ? (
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
                        <p className="mt-1 text-sm text-muted">
                          {ad.locationLabel}
                          {ad.area?.trim() ? ` · ${ad.area.trim()}` : ""}
                        </p>
                      </div>
                      <span
                        className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <p
                      className={`mt-3 rounded-lg border px-3 py-2 text-sm leading-relaxed ${
                        isExpired
                          ? "border-amber-200 bg-amber-50 text-amber-900"
                          : "border-border bg-gray-50 text-foreground"
                      }`}
                    >
                      {advertisementExpiryMessage(ad)}
                      {isLive && ad.expires_at ? (
                        <span className="text-muted">
                          {" "}
                          Posted {formatAdvertisementDate(ad.created_at)}.
                        </span>
                      ) : null}
                    </p>

                    {note ? (
                      <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-800">
                        <span className="font-semibold">
                          Note from CTMarket:
                        </span>{" "}
                        {note}
                        {ad.moderated_at ? (
                          <span className="mt-1 block text-red-700/80">
                            {formatAdvertisementDate(ad.moderated_at)}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {canEdit ? (
                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                        {isLive ? (
                          <Link
                            href={`/advertisements/${ad.id}`}
                            className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                          >
                            👁 View
                          </Link>
                        ) : null}
                        <Link
                          href={`/account/my-ads/${ad.id}/edit`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                        >
                          ✏️ Edit
                        </Link>
                        {isLive ? (
                          <form action={setAdvertisementStatusAction}>
                            <input type="hidden" name="adId" value={ad.id} />
                            <input type="hidden" name="action" value="pause" />
                            <button
                              type="submit"
                              className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                            >
                              ⏸ Pause
                            </button>
                          </form>
                        ) : null}
                        {isPaused && !moderationPaused ? (
                          <form action={setAdvertisementStatusAction}>
                            <input type="hidden" name="adId" value={ad.id} />
                            <input type="hidden" name="action" value="resume" />
                            <button
                              type="submit"
                              className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-primary bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
                            >
                              ▶ Resume
                            </button>
                          </form>
                        ) : null}
                        {moderationPaused ? (
                          <span className="text-xs font-semibold text-red-700">
                            Paused by CTMarket staff — contact CTMarket to
                            restore it.
                          </span>
                        ) : null}
                        <form
                          action={renewAdvertisementAction}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input type="hidden" name="adId" value={ad.id} />
                          <label
                            htmlFor={`renew-${ad.id}`}
                            className="sr-only"
                          >
                            Renew for how long
                          </label>
                          <select
                            id={`renew-${ad.id}`}
                            name="days"
                            defaultValue={isExpired ? "30" : "30"}
                            className="min-h-11 rounded-xl border border-border bg-gray-50 px-3 py-2 text-sm font-medium outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
                          >
                            {ADVERTISEMENT_RENEWAL_OPTIONS.map((option) => (
                              <option key={option} value={option}>
                                {RENEWAL_LABELS[option] ?? `${option} days`}
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            className={`inline-flex min-h-11 items-center gap-1 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                              isExpired
                                ? "border border-primary bg-primary text-foreground hover:bg-primary-hover"
                                : "border border-border bg-white text-foreground hover:border-primary/40 hover:text-primary-text-hover"
                            }`}
                          >
                            🔄 Renew
                          </button>
                        </form>
                        <DeleteAdvertisementForm adId={ad.id} />
                      </div>
                    ) : (
                      <p className="mt-4 border-t border-border pt-4 text-sm text-muted">
                        This advertisement was removed by CTMarket and can no
                        longer be edited.
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        buildHref={(target) =>
          target > 1 ? `/account/my-ads?page=${target}` : "/account/my-ads"
        }
      />
    </div>
  );
}
