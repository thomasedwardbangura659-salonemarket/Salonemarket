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
  "mt-1.5 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted";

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
  onboardingApproved = true,
}: {
  categories: MarketplaceCategory[];
  locations: MarketplaceDistrict[];
  mode?: "create" | "edit";
  listingId?: string;
  userId: string;
  defaults?: ListingFormDefaults;
  existingPhotos?: ExistingPhoto[];
  photosEnabled?: boolean;
  onboardingApproved?: boolean;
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
        label="Product name"
        name="title"
        required
        defaultValue={defaults.title}
        placeholder="For example: Samsung Galaxy A15 128GB"
        error={fieldErrors.title}
      />

      <label className="block" htmlFor="description">
        <span className="text-base font-semibold text-foreground">
          Describe your product
        </span>
        <textarea
          id="description"
          name="description"
          rows={5}
          required
          defaultValue={defaults.description}
          placeholder="Say what it is, what condition it is in, and what is included. For example: Used for 3 months, good condition, comes with charger and box."
          aria-invalid={fieldErrors.description ? true : undefined}
          aria-describedby={
            fieldErrors.description ? "listing-description-error" : undefined
          }
          className={`mt-1.5 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark ${
            fieldErrors.description
              ? "border-red-300 focus:border-red-400 focus:ring-red-200"
              : ""
          }`}
        />
        {fieldErrors.description ? (
          <span
            id="listing-description-error"
            className="mt-1 block text-sm font-medium text-red-700"
          >
            {fieldErrors.description}
          </span>
        ) : (
          <span className="mt-1 block text-sm text-muted">
            At least 20 characters. Buyers read this to decide whether to
            contact you.
          </span>
        )}
      </label>

      <div className={`grid gap-4 ${isEdit ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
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
          label="Price is for"
          name="priceUnit"
          defaultValue={defaults.priceUnit}
          placeholder="e.g. per bag, per month"
          hint="Leave empty if this is the total price."
          error={fieldErrors.priceUnit}
        />
        {!isEdit ? (
          <FormField
            label="How many do you have?"
            name="quantity"
            type="text"
            inputMode="numeric"
            required
            defaultValue="1"
            placeholder="1"
            hint="You can change this later."
            error={fieldErrors.quantity}
          />
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block" htmlFor="category">
          <span className="text-base font-semibold text-foreground">
            Choose a category
          </span>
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
          <span className="text-base font-semibold text-foreground">
            Sub-category
            <span className="ml-1 text-sm font-normal text-muted">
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
          <span className="text-base font-semibold text-foreground">
            Condition
          </span>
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
          label="Area (optional)"
          name="area"
          defaultValue={defaults.area}
          placeholder="e.g. Aberdeen"
          error={fieldErrors.area}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block" htmlFor="district">
          <span className="text-base font-semibold text-foreground">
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
          <span className="text-base font-semibold text-foreground">
            Town or community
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
        <span className="text-base font-semibold text-foreground">
          Extra details
          <span className="ml-1 text-sm font-normal text-muted">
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
          <span className="text-base font-semibold text-foreground">
            🖼️ Add your pictures
            <span className="ml-1 text-sm font-normal text-muted">
              (optional)
            </span>
          </span>
          <span className="text-xs text-muted">
            {totalPhotos} of {MAX_LISTING_PHOTOS} pictures added
          </span>
        </div>

        {!photosEnabled ? (
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Photo uploads are not available right now. You can still save your
            product without pictures.
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted">
              Add up to {MAX_LISTING_PHOTOS} pictures. JPG, PNG or WebP, up to
              5 MB each. Clear, bright pictures sell faster.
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
                        className="inline-flex min-h-10 w-full items-center justify-center rounded-md border border-border bg-white px-2 py-2 text-sm font-semibold text-foreground transition-colors hover:border-red-300 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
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
                        className="inline-flex min-h-10 w-full items-center justify-center rounded-md border border-border bg-white px-2 py-2 text-sm font-semibold text-foreground transition-colors hover:border-red-300 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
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

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label
                htmlFor="listing-camera"
                className={`flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-primary/50 bg-white px-4 py-4 text-center transition-colors hover:border-primary ${
                  uploading || pending || totalPhotos >= MAX_LISTING_PHOTOS
                    ? "pointer-events-none opacity-60"
                    : ""
                }`}
              >
                <span className="text-2xl" aria-hidden="true">
                  📷
                </span>
                <span className="mt-1 text-base font-semibold text-foreground">
                  Take a photo
                </span>
                <span className="mt-0.5 text-xs text-muted">
                  Use your phone camera
                </span>
                <input
                  id="listing-camera"
                  type="file"
                  accept={LISTING_PHOTO_ACCEPT}
                  capture="environment"
                  disabled={
                    uploading || pending || totalPhotos >= MAX_LISTING_PHOTOS
                  }
                  onChange={handleFiles}
                  className="sr-only"
                />
              </label>
              <label
                htmlFor="listing-photos"
                className={`flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-white px-4 py-4 text-center transition-colors hover:border-primary ${
                  uploading || pending || totalPhotos >= MAX_LISTING_PHOTOS
                    ? "pointer-events-none opacity-60"
                    : ""
                }`}
              >
                <span className="text-2xl" aria-hidden="true">
                  🖼️
                </span>
                <span className="mt-1 text-base font-semibold text-foreground">
                  Choose pictures
                </span>
                <span className="mt-0.5 text-xs text-muted">
                  From your phone or computer
                </span>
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
                  className="sr-only"
                />
              </label>
            </div>
            {uploading ? (
              <p className="mt-2 text-sm text-muted">Uploading pictures…</p>
            ) : null}
            {totalPhotos >= MAX_LISTING_PHOTOS ? (
              <p className="mt-2 text-sm text-muted">
                You have reached the maximum of {MAX_LISTING_PHOTOS} pictures.
              </p>
            ) : null}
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

      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm leading-relaxed text-amber-900">
        {isEdit
          ? onboardingApproved
            ? "Changes to a live product appear on the marketplace straight away. CTMarket does not take payments yet — agree payment and collection directly with the buyer."
            : "This product is saved privately and stays hidden from buyers until you complete your seller information. CTMarket does not take payments yet — agree payment and collection directly with the buyer."
          : onboardingApproved
            ? "Your product is published straight away. CTMarket does not take payments yet — agree payment and collection directly with the buyer."
            : "Your product is saved privately and buyers cannot see it yet. When you complete your seller information it is checked automatically and your products go live. CTMarket does not take payments yet — agree payment and collection directly with the buyer."}
      </div>

      <button
        type="submit"
        disabled={pending || uploading}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-4 text-base font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto sm:min-w-64"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            {isEdit
              ? onboardingApproved
                ? "Saving…"
                : "Saving private product…"
              : onboardingApproved
                ? "Publishing…"
                : "Saving…"}
          </>
        ) : uploading ? (
          "Uploading pictures…"
        ) : isEdit ? (
          onboardingApproved ? (
            "Save changes"
          ) : (
            "Save private product"
          )
        ) : (
          "+ ADD YOUR PRODUCT"
        )}
      </button>
    </form>
  );
}
