"use client";
/* eslint-disable @next/next/no-img-element */

import { useActionState, useState, type ChangeEvent } from "react";
import Link from "next/link";
import {
  createListingAction,
  updateListingAction,
} from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";
import {
  LISTING_PHOTO_ACCEPT,
  LISTING_PHOTO_BUCKET,
  MAX_LISTING_PHOTOS,
  MAX_LISTING_PHOTO_BYTES,
  buildListingPhotoPath,
  isListingPhotoMimeType,
} from "@/lib/listing-photos";
import type {
  MarketplaceCategory,
  MarketplaceDistrict,
} from "@/lib/marketplace";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { LISTING_CONDITIONS } from "@/lib/validation";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";

const selectClass =
  "mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted";

type ListingFormDefaults = {
  title?: string;
  description?: string;
  price?: string;
  priceUnit?: string;
  condition?: string;
  categorySlug?: string;
  subcategorySlug?: string;
  districtSlug?: string;
  localitySlug?: string;
  area?: string;
  features?: string;
};

type ExistingPhoto = {
  id: string;
  path: string;
  url: string;
};

type PendingPhoto = {
  path: string;
  previewUrl: string;
  name: string;
};

export default function ListingForm({
  categories,
  locations,
  mode = "create",
  listingId,
  userId,
  defaults = {},
  existingPhotos = [],
  photosEnabled = false,
}: {
  categories: MarketplaceCategory[];
  locations: MarketplaceDistrict[];
  mode?: "create" | "edit";
  listingId?: string;
  userId: string;
  defaults?: ListingFormDefaults;
  existingPhotos?: ExistingPhoto[];
  photosEnabled?: boolean;
}) {
  const action = mode === "edit" ? updateListingAction : createListingAction;
  const [state, formAction, pending] = useActionState(
    action,
    initialFormState
  );
  const fieldErrors = state.fieldErrors ?? {};
  const [category, setCategory] = useState(defaults.categorySlug ?? "");
  const [subcategory, setSubcategory] = useState(
    defaults.subcategorySlug ?? ""
  );
  const [district, setDistrict] = useState(defaults.districtSlug ?? "");
  const [locality, setLocality] = useState(defaults.localitySlug ?? "");
  const [removedPhotoIds, setRemovedPhotoIds] = useState<string[]>([]);
  const [newPhotos, setNewPhotos] = useState<PendingPhoto[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const topLevel = categories.filter((item) => item.parentSlug === null);
  const subcategories = categories.filter(
    (item) => item.parentSlug !== null && item.parentSlug === category
  );
  const selectedDistrict = locations.find((item) => item.slug === district);

  const removedSet = new Set(removedPhotoIds);
  const visibleExisting = existingPhotos.filter(
    (photo) => !removedSet.has(photo.id)
  );
  const totalPhotos = visibleExisting.length + newPhotos.length;
  const isEdit = mode === "edit";

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length === 0) return;

    setPhotoError(null);
    const client = getSupabaseBrowserClient();
    if (!client) {
      setPhotoError(
        "Photo uploads are not available because Supabase is not configured in this environment."
      );
      return;
    }

    const remaining =
      MAX_LISTING_PHOTOS - visibleExisting.length - newPhotos.length;
    if (files.length > remaining) {
      setPhotoError(
        remaining <= 0
          ? `You can add up to ${MAX_LISTING_PHOTOS} photos per listing. Remove a photo first.`
          : `You can add ${remaining} more ${remaining === 1 ? "photo" : "photos"} to this listing.`
      );
      return;
    }

    for (const file of files) {
      if (!isListingPhotoMimeType(file.type)) {
        setPhotoError("Photos must be JPG, PNG or WebP images.");
        return;
      }
      if (file.size > MAX_LISTING_PHOTO_BYTES) {
        setPhotoError("Each photo must be 5 MB or smaller.");
        return;
      }
    }

    setUploading(true);
    const uploaded: PendingPhoto[] = [];
    const errors: string[] = [];
    for (const file of files) {
      const path = buildListingPhotoPath(userId, file.type);
      if (!path) {
        errors.push(`${file.name} is not a supported image type.`);
        continue;
      }
      try {
        const { error } = await client.storage
          .from(LISTING_PHOTO_BUCKET)
          .upload(path, file, {
            contentType: file.type,
            upsert: false,
            cacheControl: "3600",
          });
        if (error) {
          errors.push(
            `${file.name} could not be uploaded. Check your connection and try again.`
          );
          continue;
        }
        uploaded.push({
          path,
          previewUrl: URL.createObjectURL(file),
          name: file.name,
        });
      } catch {
        errors.push(
          `${file.name} could not be uploaded. Check your connection and try again.`
        );
      }
    }
    if (uploaded.length > 0) {
      setNewPhotos((previous) => [...previous, ...uploaded]);
    }
    if (errors.length > 0) setPhotoError(errors.join(" "));
    setUploading(false);
  }

  function discardNewPhoto(path: string) {
    setNewPhotos((previous) => {
      const target = previous.find((photo) => photo.path === path);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return previous.filter((photo) => photo.path !== path);
    });
    const client = getSupabaseBrowserClient();
    if (client) {
      void client.storage
        .from(LISTING_PHOTO_BUCKET)
        .remove([path])
        .catch(() => undefined);
    }
  }

  function removeExistingPhoto(id: string) {
    setRemovedPhotoIds((previous) =>
      previous.includes(id) ? previous : [...previous, id]
    );
  }

  const displayedPhotoError = photoError ?? fieldErrors.photos;

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {isEdit && listingId ? (
        <input type="hidden" name="listingId" value={listingId} />
      ) : null}
      {state.status === "error" ? (
        <FormAlert tone="error">{state.message}</FormAlert>
      ) : null}
      {state.status === "success" ? (
        <FormAlert tone="success">{state.message}</FormAlert>
      ) : null}

      <FormField
        label="Listing title"
        name="title"
        required
        defaultValue={defaults.title}
        placeholder="For example: Samsung Galaxy A15 128GB"
        error={fieldErrors.title}
      />

      <label className="block" htmlFor="description">
        <span className="text-sm font-medium text-foreground">
          Description
        </span>
        <textarea
          id="description"
          name="description"
          rows={5}
          required
          defaultValue={defaults.description}
          placeholder="Describe the item, its condition, what is included and how buyers can collect or receive it."
          aria-invalid={fieldErrors.description ? true : undefined}
          aria-describedby={
            fieldErrors.description ? "listing-description-error" : undefined
          }
          className={`mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark ${
            fieldErrors.description
              ? "border-red-300 focus:border-red-400 focus:ring-red-200"
              : ""
          }`}
        />
        {fieldErrors.description ? (
          <span
            id="listing-description-error"
            className="mt-1 block text-xs text-red-600"
          >
            {fieldErrors.description}
          </span>
        ) : (
          <span className="mt-1 block text-xs text-muted">
            At least 20 characters. Buyers rely on this to decide whether to
            contact you.
          </span>
        )}
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Price in new Leones"
          name="price"
          type="text"
          inputMode="decimal"
          required
          defaultValue={defaults.price}
          placeholder="1500"
          error={fieldErrors.price}
        />
        <FormField
          label="Price unit"
          name="priceUnit"
          defaultValue={defaults.priceUnit}
          placeholder="e.g. per bag, per month"
          hint="Leave blank for a total price."
          error={fieldErrors.priceUnit}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block" htmlFor="category">
          <span className="text-sm font-medium text-foreground">Category</span>
          <select
            id="category"
            name="category"
            required
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              setSubcategory("");
            }}
            aria-invalid={fieldErrors.category ? true : undefined}
            className={`${selectClass} ${fieldErrors.category ? "border-red-300 focus:border-red-400 focus:ring-red-200" : ""}`}
          >
            <option value="">Select category</option>
            {topLevel.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}
              </option>
            ))}
          </select>
          {fieldErrors.category ? (
            <span className="mt-1 block text-xs text-red-600">
              {fieldErrors.category}
            </span>
          ) : (
            <span className="mt-1 block text-xs text-muted">
              No category fits?{" "}
              <Link
                href="/account/seller#suggest-category"
                className="font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Suggest a new one
              </Link>
            </span>
          )}
        </label>

        <label className="block" htmlFor="subcategory">
          <span className="text-sm font-medium text-foreground">
            Subcategory
            <span className="ml-1 text-xs font-normal text-muted">
              (optional)
            </span>
          </span>
          <select
            id="subcategory"
            name="subcategory"
            value={subcategory}
            disabled={subcategories.length === 0}
            onChange={(event) => setSubcategory(event.target.value)}
            aria-invalid={fieldErrors.subcategory ? true : undefined}
            className={`${selectClass} ${fieldErrors.subcategory ? "border-red-300 focus:border-red-400 focus:ring-red-200" : ""}`}
          >
            <option value="">
              {categories.length === 0
                ? "No categories available"
                : subcategories.length === 0
                  ? "No subcategories"
                  : "No subcategory"}
            </option>
            {subcategories.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}
              </option>
            ))}
          </select>
          {fieldErrors.subcategory ? (
            <span className="mt-1 block text-xs text-red-600">
              {fieldErrors.subcategory}
            </span>
          ) : null}
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block" htmlFor="condition">
          <span className="text-sm font-medium text-foreground">Condition</span>
          <select
            id="condition"
            name="condition"
            defaultValue={defaults.condition ?? "New"}
            aria-invalid={fieldErrors.condition ? true : undefined}
            className={`${selectClass} ${fieldErrors.condition ? "border-red-300 focus:border-red-400 focus:ring-red-200" : ""}`}
          >
            {LISTING_CONDITIONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          {fieldErrors.condition ? (
            <span className="mt-1 block text-xs text-red-600">
              {fieldErrors.condition}
            </span>
          ) : (
            <span className="mt-1 block text-xs text-muted">
              Use Service or Job for services and job adverts.
            </span>
          )}
        </label>
        <FormField
          label="Area or neighbourhood"
          name="area"
          defaultValue={defaults.area}
          placeholder="e.g. Aberdeen"
          error={fieldErrors.area}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block" htmlFor="district">
          <span className="text-sm font-medium text-foreground">
            District
          </span>
          <select
            id="district"
            name="district"
            required
            value={district}
            onChange={(event) => {
              setDistrict(event.target.value);
              setLocality("");
            }}
            aria-invalid={fieldErrors.district ? true : undefined}
            className={`${selectClass} ${fieldErrors.district ? "border-red-300 focus:border-red-400 focus:ring-red-200" : ""}`}
          >
            <option value="">Select district</option>
            {locations.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name} District
              </option>
            ))}
          </select>
          {fieldErrors.district ? (
            <span className="mt-1 block text-xs text-red-600">
              {fieldErrors.district}
            </span>
          ) : null}
        </label>

        <label className="block" htmlFor="locality">
          <span className="text-sm font-medium text-foreground">
            Town, city or community
          </span>
          <select
            id="locality"
            name="locality"
            required
            value={selectedDistrict ? locality : ""}
            disabled={!selectedDistrict}
            onChange={(event) => setLocality(event.target.value)}
            aria-invalid={fieldErrors.locality ? true : undefined}
            className={`${selectClass} ${fieldErrors.locality ? "border-red-300 focus:border-red-400 focus:ring-red-200" : ""}`}
          >
            <option value="">
              {selectedDistrict
                ? `Select a town or community in ${selectedDistrict.name}`
                : "Select a district first"}
            </option>
            {selectedDistrict?.localities.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}
              </option>
            ))}
          </select>
          {fieldErrors.locality ? (
            <span className="mt-1 block text-xs text-red-600">
              {fieldErrors.locality}
            </span>
          ) : null}
        </label>
      </div>

      <label className="block" htmlFor="features">
        <span className="text-sm font-medium text-foreground">
          Key details
          <span className="ml-1 text-xs font-normal text-muted">
            (optional)
          </span>
        </span>
        <textarea
          id="features"
          name="features"
          rows={4}
          defaultValue={defaults.features}
          placeholder={"One detail per line, for example:\n128GB storage\n12 month warranty\nDelivery in Freetown"}
          aria-invalid={fieldErrors.features ? true : undefined}
          aria-describedby={
            fieldErrors.features ? "features-error" : "features-hint"
          }
          className={`mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark ${
            fieldErrors.features
              ? "border-red-300 focus:border-red-400 focus:ring-red-200"
              : ""
          }`}
        />
        {fieldErrors.features ? (
          <span id="features-error" className="mt-1 block text-xs text-red-600">
            {fieldErrors.features}
          </span>
        ) : (
          <span id="features-hint" className="mt-1 block text-xs text-muted">
            Up to 20 short details, one per line.
          </span>
        )}
      </label>

      <div className="rounded-xl border border-border bg-gray-50/70 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label
            htmlFor="listing-photos"
            className="text-sm font-medium text-foreground"
          >
            Photos
            <span className="ml-1 text-xs font-normal text-muted">
              (optional)
            </span>
          </label>
          <span className="text-xs text-muted">
            {totalPhotos} of {MAX_LISTING_PHOTOS} photos added
          </span>
        </div>

        {!photosEnabled ? (
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Photo uploads are not enabled yet in this environment. Apply the
            latest database migration to manage listing photographs.
          </p>
        ) : (
          <>
            <p className="mt-1 text-xs text-muted">
              Add up to {MAX_LISTING_PHOTOS} photos. JPG, PNG or WebP, 5 MB
              maximum each.
            </p>

            {visibleExisting.length > 0 || newPhotos.length > 0 ? (
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {visibleExisting.map((photo, index) => (
                  <li
                    key={photo.id}
                    className="overflow-hidden rounded-lg border border-border bg-white"
                  >
                    <img
                      src={photo.url}
                      alt={`Saved listing photo ${index + 1}`}
                      className="aspect-[4/3] w-full object-cover"
                    />
                    <div className="p-2">
                      <button
                        type="button"
                        onClick={() => removeExistingPhoto(photo.id)}
                        disabled={pending}
                        className="w-full rounded-md border border-border bg-white px-2 py-1 text-xs font-semibold text-foreground transition-colors hover:border-red-300 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
                {newPhotos.map((photo) => (
                  <li
                    key={photo.path}
                    className="overflow-hidden rounded-lg border border-border bg-white"
                  >
                    <img
                      src={photo.previewUrl}
                      alt={`New listing photo ${photo.name}`}
                      className="aspect-[4/3] w-full object-cover"
                    />
                    <div className="p-2">
                      <button
                        type="button"
                        onClick={() => discardNewPhoto(photo.path)}
                        disabled={pending}
                        className="w-full rounded-md border border-border bg-white px-2 py-1 text-xs font-semibold text-foreground transition-colors hover:border-red-300 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            {removedPhotoIds.length > 0 ? (
              <p className="mt-2 text-xs text-muted">
                {removedPhotoIds.length}{" "}
                {removedPhotoIds.length === 1 ? "photo" : "photos"} will be
                removed when you save.{" "}
                <button
                  type="button"
                  onClick={() => setRemovedPhotoIds([])}
                  className="font-semibold text-primary-text hover:text-primary-text-hover"
                >
                  Undo
                </button>
              </p>
            ) : null}

            <div className="mt-3">
              <input
                id="listing-photos"
                type="file"
                accept={LISTING_PHOTO_ACCEPT}
                multiple
                disabled={
                  uploading || pending || totalPhotos >= MAX_LISTING_PHOTOS
                }
                onChange={handleFiles}
                aria-describedby={
                  displayedPhotoError ? "listing-photos-error" : undefined
                }
                className="block w-full cursor-pointer rounded-lg border border-border bg-white px-3 py-2 text-xs text-muted file:mr-3 file:rounded-md file:border-0 file:bg-primary-light file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary-text disabled:cursor-not-allowed disabled:opacity-60"
              />
              {uploading ? (
                <p className="mt-2 text-xs text-muted">Uploading photos…</p>
              ) : null}
              {totalPhotos >= MAX_LISTING_PHOTOS ? (
                <p className="mt-2 text-xs text-muted">
                  You have reached the maximum of {MAX_LISTING_PHOTOS} photos.
                </p>
              ) : null}
            </div>
          </>
        )}

        {newPhotos.map((photo) => (
          <input
            key={photo.path}
            type="hidden"
            name="newPhotoPaths"
            value={photo.path}
          />
        ))}
        {removedPhotoIds.map((id) => (
          <input key={id} type="hidden" name="removePhotoId" value={id} />
        ))}

        {displayedPhotoError ? (
          <p
            id="listing-photos-error"
            role="alert"
            className="mt-2 text-xs text-red-600"
          >
            {displayedPhotoError}
          </p>
        ) : null}
      </div>

      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
        {isEdit
          ? "Changes to a published listing appear on the marketplace immediately. CTMarket does not process payments yet — agree payment and collection directly with the buyer."
          : "Your listing is published immediately under your verified seller profile. CTMarket does not process payments yet — agree payment and collection directly with the buyer."}
      </div>

      <button
        type="submit"
        disabled={pending || uploading}
        className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            {isEdit ? "Saving…" : "Publishing…"}
          </>
        ) : uploading ? (
          "Uploading photos…"
        ) : isEdit ? (
          "Save changes"
        ) : (
          "Publish listing"
        )}
      </button>
    </form>
  );
}
