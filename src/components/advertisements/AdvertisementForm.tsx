"use client";
/* eslint-disable @next/next/no-img-element */

import { useActionState, useEffect, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import {
  createAdvertisementAction,
  updateAdvertisementAction,
} from "@/app/advertisements/actions";
import { initialFormState, type FormState } from "@/lib/account-types";
import {
  ADVERTISEMENT_DEFAULT_DAYS,
  ADVERTISEMENT_IMAGE_ACCEPT,
  ADVERTISEMENT_IMAGE_BUCKET,
  ADVERTISEMENT_IMAGE_MAX_BYTES,
  buildAdvertisementImagePath,
  isAdvertisementImageMimeType,
  validateAdvertisementFields,
} from "@/lib/advertisements";
import type {
  MarketplaceCategory,
  MarketplaceDistrict,
} from "@/lib/marketplace";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { FormAlert } from "@/components/account/FormAlert";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted";

const selectClass = `${inputClass} appearance-none`;

const labelClass = "block text-base font-semibold text-foreground";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <span id={id} className="mt-1 block text-sm font-medium text-red-700">
      {message}
    </span>
  );
}

export type AdvertisementFormDefaults = {
  title?: string;
  description?: string;
  contactPhone?: string;
  contactOther?: string;
  area?: string;
  categorySlug?: string;
  subcategorySlug?: string;
  districtSlug?: string;
  localitySlug?: string;
  existingImagePath?: string;
  existingImageUrl?: string;
};

function uploadErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("bucket not found")) {
    return "Picture uploads are not available right now. Please try again later.";
  }
  if (
    lower.includes("row-level security") ||
    lower.includes("unauthorized") ||
    lower.includes("not allowed")
  ) {
    return "Your account is not allowed to upload a picture right now. Sign in again and try once more.";
  }
  if (lower.includes("payload") || lower.includes("too large")) {
    return "That picture is too big. Choose a smaller picture (5 MB or less).";
  }
  return "The picture could not be uploaded. Check your internet connection and try again.";
}

export default function AdvertisementForm({
  categories,
  locations,
  userId,
  mode = "create",
  adId,
  defaults = {},
  imagesEnabled = true,
}: {
  categories: MarketplaceCategory[];
  locations: MarketplaceDistrict[];
  userId: string;
  mode?: "create" | "edit";
  adId?: string;
  defaults?: AdvertisementFormDefaults;
  imagesEnabled?: boolean;
}) {
  const action = mode === "edit" ? updateAdvertisementAction : createAdvertisementAction;
  const [state, formAction, pending] = useActionState(action, initialFormState);
  const serverErrors = state.fieldErrors ?? {};

  const [stepChoice, setStepChoice] = useState<{
    step: "edit" | "preview";
    snapshot: FormState;
  }>(() => ({ step: "edit", snapshot: initialFormState }));
  const step = stepChoice.snapshot === state ? stepChoice.step : "edit";
  const [title, setTitle] = useState(defaults.title ?? "");
  const [description, setDescription] = useState(defaults.description ?? "");
  const [category, setCategory] = useState(defaults.categorySlug ?? "");
  const [subcategory, setSubcategory] = useState(defaults.subcategorySlug ?? "");
  const [district, setDistrict] = useState(defaults.districtSlug ?? "");
  const [locality, setLocality] = useState(defaults.localitySlug ?? "");
  const [area, setArea] = useState(defaults.area ?? "");
  const [contactPhone, setContactPhone] = useState(defaults.contactPhone ?? "");
  const [contactOther, setContactOther] = useState(defaults.contactOther ?? "");
  const [imagePath, setImagePath] = useState(defaults.existingImagePath ?? "");
  const [previewUrl, setPreviewUrl] = useState<string | null>(
    defaults.existingImageUrl ?? null
  );
  const [uploading, setUploading] = useState(false);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  const isEdit = mode === "edit";
  const topLevel = categories.filter((item) => item.parentSlug === null);
  const subcategories = categories.filter(
    (item) => item.parentSlug !== null && item.parentSlug === category
  );
  const selectedDistrict = locations.find((item) => item.slug === district);
  const selectedLocality = selectedDistrict?.localities.find(
    (item) => item.slug === locality
  );
  const selectedCategory = topLevel.find((item) => item.slug === category);
  const selectedSubcategory = subcategories.find(
    (item) => item.slug === subcategory
  );
  const locationPreview = selectedDistrict
    ? `${selectedLocality ? `${selectedLocality.name}, ` : ""}${selectedDistrict.name} District`
    : "Location";

  const errors = { ...localErrors, ...serverErrors };

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setLocalMessage(null);
    setLocalErrors((previous) => ({ ...previous, image: "" }));

    if (!isAdvertisementImageMimeType(file.type)) {
      setLocalErrors((previous) => ({
        ...previous,
        image: "Please choose a JPG, PNG or WebP picture.",
      }));
      return;
    }
    if (file.size > ADVERTISEMENT_IMAGE_MAX_BYTES) {
      setLocalErrors((previous) => ({
        ...previous,
        image: "That picture is too big. Choose a picture that is 5 MB or smaller.",
      }));
      return;
    }
    const client = getSupabaseBrowserClient();
    if (!client) {
      setLocalErrors((previous) => ({
        ...previous,
        image: "Picture uploads are not available because Supabase is not configured in this environment.",
      }));
      return;
    }
    const path = buildAdvertisementImagePath(userId, file.type);
    if (!path) {
      setLocalErrors((previous) => ({
        ...previous,
        image: "Please choose a JPG, PNG or WebP picture.",
      }));
      return;
    }

    setUploading(true);
    try {
      const { error } = await client.storage
        .from(ADVERTISEMENT_IMAGE_BUCKET)
        .upload(path, file, {
          contentType: file.type,
          upsert: false,
          cacheControl: "3600",
        });
      if (error) {
        setLocalErrors((previous) => ({
          ...previous,
          image: uploadErrorMessage(error.message ?? ""),
        }));
        return;
      }
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      const url = URL.createObjectURL(file);
      objectUrlRef.current = url;
      setImagePath(path);
      setPreviewUrl(url);
    } catch {
      setLocalErrors((previous) => ({
        ...previous,
        image: "The picture could not be uploaded. Check your internet connection and try again.",
      }));
    } finally {
      setUploading(false);
    }
  }

  function handlePreview() {
    setLocalMessage(null);
    const nextErrors = validateAdvertisementFields({
      title,
      description,
      contactPhone,
      contactOther,
      category,
      district,
      locality,
      area,
      imagePath,
    });
    if (Object.keys(nextErrors).length > 0) {
      setLocalErrors(nextErrors);
      setLocalMessage("Please fix the highlighted items before previewing your advertisement.");
      return;
    }
    setLocalErrors({});
    setStepChoice({ step: "preview", snapshot: state });
  }

  return (
    <form action={formAction} className="space-y-5" noValidate>
      {isEdit && adId ? <input type="hidden" name="adId" value={adId} /> : null}
      <input type="hidden" name="imagePath" value={imagePath} />
      <input type="hidden" name="title" value={title} />
      <input type="hidden" name="description" value={description} />
      <input type="hidden" name="category" value={category} />
      <input type="hidden" name="subcategory" value={subcategory} />
      <input type="hidden" name="district" value={district} />
      <input type="hidden" name="locality" value={locality} />
      <input type="hidden" name="area" value={area} />
      <input type="hidden" name="contactPhone" value={contactPhone} />
      <input type="hidden" name="contactOther" value={contactOther} />

      {state.status === "error" ? (
        <FormAlert tone="error">{state.message}</FormAlert>
      ) : null}
      {localMessage && step === "edit" ? (
        <div role="alert">
          <FormAlert tone="error">{localMessage}</FormAlert>
        </div>
      ) : null}

      {step === "edit" ? (
        <div className="space-y-5">
          {/* 1. Flyer picture */}
          <section className="rounded-2xl border-2 border-dashed border-primary/40 bg-primary-light/40 p-4 sm:p-5">
            <h3 className="text-lg font-bold">1. Add your picture</h3>
            <p className="mt-1 text-base text-muted">
              Show your flyer, poster or a photo of what you are advertising.
              JPG, PNG or WebP, up to 5 MB.
            </p>

            {!imagesEnabled ? (
              <p className="mt-3 text-sm text-muted">
                Picture uploads are not available right now. Please try again
                later.
              </p>
            ) : (
              <>
                {previewUrl ? (
                  <div className="mt-4">
                    <img
                      src={previewUrl}
                      alt="Your advertisement picture preview"
                      className="mx-auto max-h-80 w-full max-w-md rounded-xl border border-border bg-white object-contain"
                    />
                  </div>
                ) : (
                  <div className="mt-4 flex h-40 items-center justify-center rounded-xl border border-border bg-white text-base font-semibold text-muted">
                    Your picture will appear here
                  </div>
                )}

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label
                    htmlFor="ad-camera"
                    className={`flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-center text-base font-bold text-foreground transition-colors hover:bg-primary-hover ${
                      uploading || pending ? "pointer-events-none opacity-60" : ""
                    }`}
                  >
                    <span aria-hidden>📷</span>
                    {previewUrl ? "Take a new photo" : "Take a photo with camera"}
                    <input
                      id="ad-camera"
                      type="file"
                      accept={ADVERTISEMENT_IMAGE_ACCEPT}
                      capture="environment"
                      className="sr-only"
                      disabled={uploading || pending}
                      onChange={handleFile}
                    />
                  </label>
                  <label
                    htmlFor="ad-upload"
                    className={`flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-primary bg-white px-4 py-3 text-center text-base font-bold text-primary-text transition-colors hover:bg-primary-light ${
                      uploading || pending ? "pointer-events-none opacity-60" : ""
                    }`}
                  >
                    <span aria-hidden>🖼️</span>
                    {previewUrl ? "Choose another picture" : "Choose from phone or computer"}
                    <input
                      id="ad-upload"
                      type="file"
                      accept={ADVERTISEMENT_IMAGE_ACCEPT}
                      className="sr-only"
                      disabled={uploading || pending}
                      onChange={handleFile}
                    />
                  </label>
                </div>
                {uploading ? (
                  <p className="mt-2 text-sm font-semibold text-primary-text">
                    Uploading your picture…
                  </p>
                ) : null}
                <FieldError id="ad-image-error" message={errors.image} />
              </>
            )}
          </section>

          {/* 2. Simple details */}
          <section className="space-y-4 rounded-2xl border border-border bg-white p-4 sm:p-5">
            <h3 className="text-lg font-bold">2. Write about your advertisement</h3>

            <label className={labelClass} htmlFor="ad-title">
              Short title
              <input
                id="ad-title"
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={120}
                placeholder="For example: 2 bedroom house for rent in Freetown"
                aria-invalid={errors.title ? true : undefined}
                aria-describedby={errors.title ? "ad-title-error" : undefined}
                className={`${inputClass} ${errors.title ? "border-red-300" : ""}`}
              />
              <FieldError id="ad-title-error" message={errors.title} />
            </label>

            <label className={labelClass} htmlFor="ad-description">
              Short description
              <textarea
                id="ad-description"
                rows={4}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={2000}
                placeholder="For example: Clean 2 bedroom house with water and parking. Available from 1 January. Call to arrange a visit."
                aria-invalid={errors.description ? true : undefined}
                aria-describedby={
                  errors.description ? "ad-description-error" : undefined
                }
                className={`${inputClass} ${errors.description ? "border-red-300" : ""}`}
              />
              <FieldError id="ad-description-error" message={errors.description} />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelClass} htmlFor="ad-category">
                Category
                <select
                  id="ad-category"
                  value={category}
                  onChange={(event) => {
                    setCategory(event.target.value);
                    setSubcategory("");
                  }}
                  aria-invalid={errors.category ? true : undefined}
                  className={`${selectClass} ${errors.category ? "border-red-300" : ""}`}
                >
                  <option value="">Choose a category</option>
                  {topLevel.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <FieldError id="ad-category-error" message={errors.category} />
              </label>

              <label className={labelClass} htmlFor="ad-subcategory">
                Sub-category{" "}
                <span className="text-sm font-normal text-muted">(optional)</span>
                <select
                  id="ad-subcategory"
                  value={subcategory}
                  disabled={subcategories.length === 0}
                  onChange={(event) => setSubcategory(event.target.value)}
                  className={selectClass}
                >
                  <option value="">
                    {subcategories.length === 0 ? "Choose a category first" : "No sub-category"}
                  </option>
                  {subcategories.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <FieldError id="ad-subcategory-error" message={errors.subcategory} />
              </label>
            </div>
          </section>

          {/* 3. Location */}
          <section className="space-y-4 rounded-2xl border border-border bg-white p-4 sm:p-5">
            <h3 className="text-lg font-bold">3. Where is it?</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelClass} htmlFor="ad-district">
                District
                <select
                  id="ad-district"
                  value={district}
                  onChange={(event) => {
                    setDistrict(event.target.value);
                    setLocality("");
                  }}
                  aria-invalid={errors.district ? true : undefined}
                  className={`${selectClass} ${errors.district ? "border-red-300" : ""}`}
                >
                  <option value="">Choose your district</option>
                  {locations.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name} District
                    </option>
                  ))}
                </select>
                <FieldError id="ad-district-error" message={errors.district} />
              </label>

              <label className={labelClass} htmlFor="ad-locality">
                Town, city or community
                <select
                  id="ad-locality"
                  value={selectedDistrict ? locality : ""}
                  disabled={!selectedDistrict}
                  onChange={(event) => setLocality(event.target.value)}
                  aria-invalid={errors.locality ? true : undefined}
                  className={`${selectClass} ${errors.locality ? "border-red-300" : ""}`}
                >
                  <option value="">
                    {selectedDistrict
                      ? `Choose a place in ${selectedDistrict.name}`
                      : "Choose a district first"}
                  </option>
                  {selectedDistrict?.localities.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <FieldError id="ad-locality-error" message={errors.locality} />
              </label>
            </div>
            <label className={labelClass} htmlFor="ad-area">
              Area or street{" "}
              <span className="text-sm font-normal text-muted">(optional)</span>
              <input
                id="ad-area"
                type="text"
                value={area}
                onChange={(event) => setArea(event.target.value)}
                maxLength={120}
                placeholder="For example: Aberdeen, near the market"
                className={inputClass}
              />
              <FieldError id="ad-area-error" message={errors.area} />
            </label>
          </section>

          {/* 4. Contact */}
          <section className="space-y-4 rounded-2xl border border-border bg-white p-4 sm:p-5">
            <h3 className="text-lg font-bold">4. How can people contact you?</h3>
            <label className={labelClass} htmlFor="ad-phone">
              Phone number people should call
              <input
                id="ad-phone"
                type="tel"
                inputMode="tel"
                value={contactPhone}
                onChange={(event) => setContactPhone(event.target.value)}
                maxLength={30}
                placeholder="For example: +232 76 123 456"
                autoComplete="tel"
                aria-invalid={errors.contactPhone ? true : undefined}
                className={`${inputClass} ${errors.contactPhone ? "border-red-300" : ""}`}
              />
              <FieldError id="ad-phone-error" message={errors.contactPhone} />
            </label>
            <label className={labelClass} htmlFor="ad-other">
              Other contact{" "}
              <span className="text-sm font-normal text-muted">(optional)</span>
              <input
                id="ad-other"
                type="text"
                value={contactOther}
                onChange={(event) => setContactOther(event.target.value)}
                maxLength={120}
                placeholder="For example: WhatsApp +232 76 123 456 or name@email.com"
                className={inputClass}
              />
              <FieldError id="ad-other-error" message={errors.contactOther} />
            </label>
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
              Advertisements follow CTMarket rules. Do not post stolen items,
              weapons, illegal drugs or false information. Advertisements stay
              live for {ADVERTISEMENT_DEFAULT_DAYS} days and you can renew them
              at any time.
            </div>
          </section>

          <button
            type="button"
            onClick={handlePreview}
            disabled={uploading || pending}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-lg font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
          >
            <span aria-hidden>👀</span>
            Preview my advertisement
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-white p-4 sm:p-6">
            <p className="text-xs font-bold uppercase tracking-wide text-primary-text">
              Preview — this is how people will see it
            </p>
            <div className="mt-3 overflow-hidden rounded-xl border border-border">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Advertisement flyer preview"
                  className="max-h-[26rem] w-full bg-gray-100 object-contain"
                />
              ) : null}
              <div className="p-4 sm:p-5">
                <p className="text-sm font-semibold uppercase tracking-wide text-primary-text">
                  {selectedCategory?.name ?? "Category"}
                  {selectedSubcategory ? ` · ${selectedSubcategory.name}` : ""}
                </p>
                <h3 className="mt-1 text-2xl font-bold leading-snug">{title}</h3>
                <p className="mt-1 text-base text-muted">
                  📍 {locationPreview}
                  {area ? ` · ${area}` : ""}
                </p>
                <p className="mt-3 whitespace-pre-line text-base leading-relaxed text-foreground">
                  {description}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <span className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 py-2 text-base font-bold text-foreground">
                    📞 Call {contactPhone}
                  </span>
                  {contactOther ? (
                    <span className="text-base text-muted">{contactOther}</span>
                  ) : null}
                </div>
                <p className="mt-3 text-sm text-muted">
                  Live for {ADVERTISEMENT_DEFAULT_DAYS} days. You can pause, renew
                  or delete it at any time.
                </p>
              </div>
            </div>
          </div>

          {isEdit ? (
            <p className="text-sm text-muted">
              Your picture and details can still be changed. Use “Go back and
              change” to edit them.
            </p>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="submit"
              disabled={pending || uploading}
              className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-lg font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
            >
              {pending ? (
                <>
                  <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  Publishing…
                </>
              ) : (
                <>
                  <span aria-hidden>✅</span>
                  {isEdit ? "Save my changes" : "Publish my advertisement"}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setStepChoice({ step: "edit", snapshot: state })}
              disabled={pending}
              className="flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 border-border bg-white px-6 py-3 text-base font-bold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover disabled:opacity-60"
            >
              <span aria-hidden>✏️</span>
              Go back and change
            </button>
          </div>
        </div>
      )}

      {step === "edit" ? (
        <p className="text-center text-sm text-muted">
          Need to sell a product instead?{" "}
          <Link
            href="/sell"
            className="font-semibold text-primary-text hover:text-primary-text-hover"
          >
            Sell Something →
          </Link>
        </p>
      ) : null}
    </form>
  );
}
