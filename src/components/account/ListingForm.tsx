"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { createListingAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";
import type {
  MarketplaceCategory,
  MarketplaceDistrict,
} from "@/lib/marketplace";
import { LISTING_CONDITIONS } from "@/lib/validation";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";

const selectClass =
  "mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary focus:bg-white focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted";

export default function ListingForm({
  categories,
  locations,
}: {
  categories: MarketplaceCategory[];
  locations: MarketplaceDistrict[];
}) {
  const [state, formAction, pending] = useActionState(
    createListingAction,
    initialFormState
  );
  const fieldErrors = state.fieldErrors ?? {};
  const [category, setCategory] = useState("");
  const [subcategory, setSubcategory] = useState("");
  const [district, setDistrict] = useState("");
  const [locality, setLocality] = useState("");

  const topLevel = categories.filter((item) => item.parentSlug === null);
  const subcategories = categories.filter(
    (item) => item.parentSlug !== null && item.parentSlug === category
  );
  const selectedDistrict = locations.find((item) => item.slug === district);

  return (
    <form action={formAction} className="space-y-4" noValidate>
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
          placeholder="Describe the item, its condition, what is included and how buyers can collect or receive it."
          aria-invalid={fieldErrors.description ? true : undefined}
          aria-describedby={
            fieldErrors.description ? "listing-description-error" : undefined
          }
          className={`mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary focus:bg-white focus:ring-1 focus:ring-primary ${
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
          placeholder="1500"
          error={fieldErrors.price}
        />
        <FormField
          label="Price unit"
          name="priceUnit"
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
                className="font-semibold text-primary hover:text-primary-dark"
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
            defaultValue="New"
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
          placeholder={"One detail per line, for example:\n128GB storage\n12 month warranty\nDelivery in Freetown"}
          aria-invalid={fieldErrors.features ? true : undefined}
          aria-describedby={
            fieldErrors.features ? "features-error" : "features-hint"
          }
          className={`mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary focus:bg-white focus:ring-1 focus:ring-primary ${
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

      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
        Your listing is published immediately under your verified seller
        profile. Salone Market does not process payments yet — agree payment
        and collection directly with the buyer.
      </div>

      <button
        type="submit"
        disabled={pending}
        className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Publishing…
          </>
        ) : (
          "Publish listing"
        )}
      </button>
    </form>
  );
}
