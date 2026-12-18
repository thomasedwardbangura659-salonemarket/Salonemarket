"use client";

import { useActionState, useState } from "react";
import { submitSellerAction, updateSellerAction } from "@/app/account/actions";
import { initialFormState, type SellerType } from "@/lib/account-types";
import type { MarketplaceDistrict } from "@/lib/marketplace";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";

type SellerDefaults = {
  sellerType: SellerType;
  storeName: string;
  contactPhone: string;
  district: string;
  locality: string;
  area: string;
  description: string;
  businessAddress: string;
};

const emptyDefaults: SellerDefaults = {
  sellerType: "individual",
  storeName: "",
  contactPhone: "",
  district: "",
  locality: "",
  area: "",
  description: "",
  businessAddress: "",
};

const selectClass =
  "mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted";

export default function SellerProfileForm({
  mode,
  defaults,
  locations,
}: {
  mode: "create" | "edit";
  defaults?: Partial<SellerDefaults>;
  locations: MarketplaceDistrict[];
}) {
  const action = mode === "edit" ? updateSellerAction : submitSellerAction;
  const [state, formAction, pending] = useActionState(
    action,
    initialFormState
  );
  const values = { ...emptyDefaults, ...defaults };
  const [sellerType, setSellerType] = useState<SellerType>(values.sellerType);
  const [district, setDistrict] = useState(values.district);
  const [locality, setLocality] = useState(values.locality);
  const selectedDistrict = locations.find((item) => item.slug === district);
  const fieldErrors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.status === "error" ? (
        <FormAlert tone="error">{state.message}</FormAlert>
      ) : null}

      <fieldset>
        <legend className="text-sm font-medium text-foreground">
          Seller type
        </legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {[
            {
              value: "individual" as const,
              title: "Individual seller",
              description: "Sell your own items under your name.",
            },
            {
              value: "business" as const,
              title: "Registered business",
              description: "Sell on behalf of a shop or company.",
            },
          ].map((option) => (
            <label
              key={option.value}
              className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                sellerType === option.value
                  ? "border-primary bg-primary-light/60 ring-1 ring-primary-dark"
                  : "border-border bg-white hover:border-primary/40"
              }`}
            >
              <input
                type="radio"
                name="sellerType"
                value={option.value}
                checked={sellerType === option.value}
                onChange={() => setSellerType(option.value)}
                className="sr-only"
              />
              <span className="block text-sm font-semibold">
                {option.title}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-muted">
                {option.description}
              </span>
            </label>
          ))}
        </div>
        {fieldErrors.sellerType ? (
          <span className="mt-1 block text-xs text-red-600">
            {fieldErrors.sellerType}
          </span>
        ) : null}
      </fieldset>

      <FormField
        label={
          sellerType === "business" ? "Business name" : "Store name"
        }
        name="storeName"
        autoComplete="organization"
        required
        defaultValue={values.storeName}
        error={fieldErrors.storeName}
      />
      <FormField
        label="Contact phone"
        name="contactPhone"
        type="tel"
        autoComplete="tel"
        required
        defaultValue={values.contactPhone}
        hint="Buyers will use this number to reach you."
        error={fieldErrors.contactPhone}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block" htmlFor="district">
          <span className="text-sm font-medium text-foreground">District</span>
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
            aria-describedby={
              fieldErrors.district ? "district-error" : undefined
            }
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
            <span id="district-error" className="mt-1 block text-xs text-red-600">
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
            aria-describedby={
              fieldErrors.locality ? "locality-error" : undefined
            }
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
            <span id="locality-error" className="mt-1 block text-xs text-red-600">
              {fieldErrors.locality}
            </span>
          ) : null}
        </label>
      </div>

      <FormField
        label="Area or neighbourhood"
        name="area"
        defaultValue={values.area}
        placeholder="Aberdeen"
        error={fieldErrors.area}
      />

      {sellerType === "business" ? (
        <FormField
          label="Business address"
          name="businessAddress"
          autoComplete="street-address"
          required
          defaultValue={values.businessAddress}
          placeholder="Street, building and area"
          error={fieldErrors.businessAddress}
        />
      ) : null}

      <label className="block" htmlFor="description">
        <span className="text-sm font-medium text-foreground">
          What do you sell?
        </span>
        <textarea
          id="description"
          name="description"
          rows={4}
          required
          defaultValue={values.description}
          placeholder="Describe your products, how long you have been selling and how buyers can collect or receive items."
          aria-invalid={fieldErrors.description ? true : undefined}
          aria-describedby={
            fieldErrors.description ? "description-error" : undefined
          }
          className={`mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark ${
            fieldErrors.description
              ? "border-red-300 focus:border-red-400 focus:ring-red-200"
              : ""
          }`}
        />
        {fieldErrors.description ? (
          <span id="description-error" className="mt-1 block text-xs text-red-600">
            {fieldErrors.description}
          </span>
        ) : (
          <span className="mt-1 block text-xs text-muted">
            At least 20 characters. This helps during verification.
          </span>
        )}
      </label>

      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
        Submitting does not verify your seller account automatically. Every
        seller profile is reviewed before verification is granted.
      </div>

      <button
        type="submit"
        disabled={pending}
        className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            {mode === "edit" ? "Saving…" : "Submitting…"}
          </>
        ) : mode === "edit" ? (
          "Save seller details"
        ) : (
          "Submit for verification"
        )}
      </button>
    </form>
  );
}
