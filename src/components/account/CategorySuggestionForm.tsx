"use client";

import { useActionState } from "react";
import { suggestCategoryAction } from "@/app/account/actions";
import { initialFormState } from "@/lib/account-types";
import type { MarketplaceCategory } from "@/lib/marketplace";
import { FormAlert } from "./FormAlert";
import FormField from "./FormField";

const selectClass =
  "mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark";

export default function CategorySuggestionForm({
  categories,
}: {
  categories: MarketplaceCategory[];
}) {
  const [state, formAction, pending] = useActionState(
    suggestCategoryAction,
    initialFormState
  );
  const fieldErrors = state.fieldErrors ?? {};
  const parents = categories.filter((category) => category.parentSlug === null);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.status === "error" ? (
        <FormAlert tone="error">{state.message}</FormAlert>
      ) : null}
      {state.status === "success" ? (
        <FormAlert tone="success">{state.message}</FormAlert>
      ) : null}

      <FormField
        label="Category name"
        name="name"
        required
        placeholder="For example: Solar and Power Equipment"
        error={fieldErrors.name}
      />

      <label className="block" htmlFor="parentId">
        <span className="text-sm font-medium text-foreground">
          Parent category
          <span className="ml-1 text-xs font-normal text-muted">(optional)</span>
        </span>
        <select
          id="parentId"
          name="parentId"
          defaultValue=""
          aria-invalid={fieldErrors.parentId ? true : undefined}
          className={selectClass}
        >
          <option value="">No parent — suggest a top-level category</option>
          {parents.map((category) => (
            <option key={category.slug} value={category.id ?? ""}>
              {category.name}
            </option>
          ))}
        </select>
        {fieldErrors.parentId ? (
          <span className="mt-1 block text-xs text-red-600">
            {fieldErrors.parentId}
          </span>
        ) : (
          <span className="mt-1 block text-xs text-muted">
            Choose a parent to suggest a subcategory.
          </span>
        )}
      </label>

      <label className="block" htmlFor="description">
        <span className="text-sm font-medium text-foreground">
          Description
        </span>
        <textarea
          id="description"
          name="description"
          rows={3}
          required
          placeholder="What products or services belong in this category?"
          aria-invalid={fieldErrors.description ? true : undefined}
          aria-describedby={
            fieldErrors.description ? "suggestion-description-error" : undefined
          }
          className={`mt-1.5 w-full rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark ${
            fieldErrors.description
              ? "border-red-300 focus:border-red-400 focus:ring-red-200"
              : ""
          }`}
        />
        {fieldErrors.description ? (
          <span
            id="suggestion-description-error"
            className="mt-1 block text-xs text-red-600"
          >
            {fieldErrors.description}
          </span>
        ) : (
          <span className="mt-1 block text-xs text-muted">
            Suggestions are reviewed by an administrator before they appear on
            the site.
          </span>
        )}
      </label>

      <button
        type="submit"
        disabled={pending}
        className="flex items-center justify-center gap-2 rounded-lg border border-primary bg-white px-5 py-2.5 text-sm font-semibold text-primary-text transition-colors hover:bg-primary-light/50 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
            Sending…
          </>
        ) : (
          "Suggest category"
        )}
      </button>
    </form>
  );
}
