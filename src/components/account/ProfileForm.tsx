"use client";

import { useActionState, useState } from "react";
import { updateProfileAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";
import type { MarketplaceDistrict } from "@/lib/marketplace";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";

const selectClass =
  "mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted";

export default function ProfileForm({
  email,
  defaultName,
  defaultPhone,
  locations,
  defaultDistrict = "",
  defaultLocality = "",
}: {
  email: string;
  defaultName: string;
  defaultPhone: string;
  locations: MarketplaceDistrict[];
  defaultDistrict?: string;
  defaultLocality?: string;
}) {
  const [state, formAction, pending] = useActionState(
    updateProfileAction,
    initialFormState
  );
  const [district, setDistrict] = useState(defaultDistrict);
  const [locality, setLocality] = useState(defaultLocality);
  const selectedDistrict = locations.find((item) => item.slug === district);
  const fieldErrors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.status === "error" ? (
        <FormAlert tone="error">{state.message}</FormAlert>
      ) : null}
      {state.status === "success" ? (
        <FormAlert tone="success">{state.message}</FormAlert>
      ) : null}

      <div>
        <span className="text-sm font-medium text-foreground">
          Account email
        </span>
        <p className="mt-1.5 rounded-lg border border-border bg-gray-100 px-3 py-2.5 text-sm text-muted">
          {email}
        </p>
        <p className="mt-1 text-xs text-muted">
          Email changes are not available yet. Your email is confirmed by
          Supabase before you can sign in.
        </p>
      </div>

      <FormField
        label="Full name"
        name="fullName"
        autoComplete="name"
        required
        defaultValue={defaultName}
        error={state.fieldErrors?.fullName}
      />
      <FormField
        label="Phone number"
        name="phone"
        type="tel"
        autoComplete="tel"
        defaultValue={defaultPhone}
        hint="Used for account contact and seller enquiries."
        error={state.fieldErrors?.phone}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block" htmlFor="district">
          <span className="text-sm font-medium text-foreground">
            District
            <span className="ml-1 text-xs font-normal text-muted">
              (optional)
            </span>
          </span>
          <select
            id="district"
            name="district"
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
            <span className="ml-1 text-xs font-normal text-muted">
              (optional)
            </span>
          </span>
          <select
            id="locality"
            name="locality"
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
          ) : (
            <span className="mt-1 block text-xs text-muted">
              Used to show relevant listings near you.
            </span>
          )}
        </label>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            Saving…
          </>
        ) : (
          "Save changes"
        )}
      </button>
    </form>
  );
}
