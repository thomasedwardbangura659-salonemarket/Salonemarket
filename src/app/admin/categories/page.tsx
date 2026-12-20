import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import { formatAccountDate } from "@/lib/account-types";
import { requireAdminPermission } from "@/lib/admin-permissions";
import {
  createCategoryAction,
  reviewCategorySuggestionAction,
  toggleCategoryAction,
  updateCategoryAction,
} from "../actions";

export const metadata: Metadata = {
  title: "Categories — Founder Admin",
  description: "Create, edit and deactivate CTMarket product categories.",
};

const ERROR_MESSAGES: Record<string, string> = {
  unauthorised: "You do not have permission for that action.",
  invalid: "That request was invalid. Check the values and try again.",
  "not-found": "That category or suggestion could not be found.",
  duplicate:
    "A category with that name or slug already exists. Try a different slug.",
  "invalid-choice":
    "Subcategories can only be created under a top-level category.",
  migration:
    "Category management needs the latest database migration. Apply supabase/migrations/20261214120100_categories.sql first.",
  unknown: "The change could not be saved. Please try again.",
};

const inputClass =
  "w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark";

type CategoryRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  tagline: string;
  parent_id: string | null;
  sort_order: number;
  is_active: boolean;
};

type SuggestionRow = {
  id: string;
  suggested_by: string;
  name: string;
  description: string;
  parent_id: string | null;
  status: string;
  admin_note: string | null;
  reviewed_at: string | null;
  created_at: string;
};

type Suggester = { id: string; full_name: string; email: string };

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function CategoryEditor({
  category,
  parentName,
}: {
  category: CategoryRow;
  parentName: string | null;
}) {
  return (
    <div className="rounded-lg border border-border bg-gray-50/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{category.name}</p>
          <p className="mt-0.5 text-xs text-muted">
            /categories/{category.slug}
            {parentName ? ` · Subcategory of ${parentName}` : " · Top level"} ·
            Order {category.sort_order}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              category.is_active
                ? "border-green-200 bg-green-50 text-green-800"
                : "border-gray-300 bg-gray-100 text-gray-600"
            }`}
          >
            {category.is_active ? "Active" : "Inactive"}
          </span>
          <form action={toggleCategoryAction}>
            <input type="hidden" name="categoryId" value={category.id} />
            <input
              type="hidden"
              name="active"
              value={category.is_active ? "false" : "true"}
            />
            <button
              type="submit"
              className={
                category.is_active
                  ? "rounded-md border border-border bg-white px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:border-red-200 hover:text-red-700"
                  : "rounded-md border border-primary bg-white px-2.5 py-1 text-xs font-semibold text-primary-text transition-colors hover:bg-primary-light"
              }
            >
              {category.is_active ? "Deactivate" : "Activate"}
            </button>
          </form>
        </div>
      </div>

      <details className="mt-3">
        <summary className="cursor-pointer text-xs font-semibold text-primary-text hover:text-primary-text-hover">
          Edit category
        </summary>
        <form action={updateCategoryAction} className="mt-3 space-y-3">
          <input type="hidden" name="categoryId" value={category.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-muted">
              Name
              <input
                name="name"
                required
                defaultValue={category.name}
                aria-label={`Name for ${category.name}`}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="block text-xs font-medium text-muted">
              Sort order
              <input
                name="sortOrder"
                type="number"
                defaultValue={category.sort_order}
                aria-label={`Sort order for ${category.name}`}
                className={`mt-1 ${inputClass}`}
              />
            </label>
          </div>
          <label className="block text-xs font-medium text-muted">
            Tagline
            <input
              name="tagline"
              defaultValue={category.tagline}
              maxLength={120}
              aria-label={`Tagline for ${category.name}`}
              className={`mt-1 ${inputClass}`}
            />
          </label>
          <label className="block text-xs font-medium text-muted">
            Description
            <textarea
              name="description"
              rows={2}
              defaultValue={category.description}
              maxLength={600}
              aria-label={`Description for ${category.name}`}
              className={`mt-1 ${inputClass}`}
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary-hover"
          >
            Save changes
          </button>
        </form>
      </details>
    </div>
  );
}

export default async function AdminCategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireAdminPermission("category_management");

  const created = firstParam(params.created) === "1";
  const updated = firstParam(params.updated) === "1";
  const reviewed = firstParam(params.reviewed);
  const errorParam = firstParam(params.error);

  const [categoriesResult, suggestionsResult] = await Promise.all([
    supabase
      .from("categories")
      .select(
        "id, slug, name, description, tagline, parent_id, sort_order, is_active"
      )
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("category_suggestions")
      .select(
        "id, suggested_by, name, description, parent_id, status, admin_note, reviewed_at, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const categoriesUnavailable =
    categoriesResult.error?.code === "42P01" ||
    categoriesResult.error?.code === "PGRST205" ||
    categoriesResult.error?.code === "42703";
  const suggestionsUnavailable =
    suggestionsResult.error?.code === "42P01" ||
    suggestionsResult.error?.code === "PGRST205" ||
    suggestionsResult.error?.code === "42703";

  const categories = (categoriesResult.data ?? []) as CategoryRow[];
  const suggestions = (suggestionsResult.data ?? []) as SuggestionRow[];

  const suggesterIds = [
    ...new Set(suggestions.map((suggestion) => suggestion.suggested_by)),
  ];
  const suggesterById = new Map<string, Suggester>();
  if (suggesterIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", suggesterIds);
    for (const profile of (profiles ?? []) as Suggester[]) {
      suggesterById.set(profile.id, profile);
    }
  }

  const categoryById = new Map(
    categories.map((category) => [category.id, category])
  );
  const topLevel = categories.filter((category) => category.parent_id === null);
  const pendingSuggestions = suggestions.filter(
    (suggestion) => suggestion.status === "pending"
  );
  const reviewedSuggestions = suggestions
    .filter((suggestion) => suggestion.status !== "pending")
    .slice(0, 20);
  const activeCount = categories.filter((category) => category.is_active).length;

  return (
    <div className="space-y-4">
      {created ? (
        <FormAlert tone="success">Category created and published.</FormAlert>
      ) : null}
      {updated ? (
        <FormAlert tone="success">Category updated.</FormAlert>
      ) : null}
      {reviewed === "approved" ? (
        <FormAlert tone="success">
          Suggestion approved and published as a category.
        </FormAlert>
      ) : null}
      {reviewed === "rejected" ? (
        <FormAlert tone="success">Suggestion rejected.</FormAlert>
      ) : null}
      {ERROR_MESSAGES[errorParam] ? (
        <FormAlert tone="error">{ERROR_MESSAGES[errorParam]}</FormAlert>
      ) : null}

      {categoriesUnavailable ? (
        <FormAlert tone="warning">
          Category management is not set up yet. Apply{" "}
          <code className="font-mono text-xs">
            supabase/migrations/20261214120100_categories.sql
          </code>{" "}
          to enable category management.
        </FormAlert>
      ) : (
        <>
          <section className="rounded-xl border border-border bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Category suggestions</h2>
                <p className="mt-1 text-sm text-muted">
                  Sellers can suggest categories that do not exist yet. Nothing
                  appears publicly until you approve it here.
                </p>
              </div>
              <Link
                href="/categories"
                className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                View public categories →
              </Link>
            </div>

            {suggestionsUnavailable ? (
              <p className="mt-4 rounded-lg border border-dashed border-border bg-gray-50 p-4 text-sm text-muted">
                Category suggestions are not available yet. Apply the categories
                migration to enable them.
              </p>
            ) : pendingSuggestions.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-border bg-gray-50 p-4 text-sm text-muted">
                No suggestions are waiting for review.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {pendingSuggestions.map((suggestion) => {
                  const suggester = suggesterById.get(suggestion.suggested_by);
                  const parent = suggestion.parent_id
                    ? categoryById.get(suggestion.parent_id)
                    : null;
                  return (
                    <li
                      key={suggestion.id}
                      className="rounded-lg border border-border bg-gray-50/60 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium">{suggestion.name}</p>
                          <p className="mt-0.5 text-xs text-muted">
                            {suggester
                              ? `${suggester.full_name || "Seller"} (${suggester.email})`
                              : "Seller"}{" "}
                            · {formatAccountDate(suggestion.created_at)} ·{" "}
                            {parent
                              ? `Subcategory of ${parent.name}`
                              : "Top-level category"}
                          </p>
                        </div>
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                          Pending
                        </span>
                      </div>
                      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-foreground">
                        {suggestion.description}
                      </p>
                      <form
                        action={reviewCategorySuggestionAction}
                        className="mt-3 space-y-2 border-t border-border pt-3"
                      >
                        <input
                          type="hidden"
                          name="suggestionId"
                          value={suggestion.id}
                        />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <label className="block text-xs font-medium text-muted">
                            Slug for approval (optional)
                            <input
                              name="slug"
                              placeholder="Derived from name if blank"
                              aria-label={`Slug for ${suggestion.name}`}
                              className={`mt-1 ${inputClass}`}
                            />
                          </label>
                          <label className="block text-xs font-medium text-muted">
                            Note to seller (optional)
                            <input
                              name="note"
                              maxLength={400}
                              aria-label={`Review note for ${suggestion.name}`}
                              className={`mt-1 ${inputClass}`}
                            />
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="submit"
                            name="decision"
                            value="approved"
                            className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary-hover"
                          >
                            Approve and publish
                          </button>
                          <button
                            type="submit"
                            name="decision"
                            value="rejected"
                            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100"
                          >
                            Reject
                          </button>
                        </div>
                      </form>
                    </li>
                  );
                })}
              </ul>
            )}

            {reviewedSuggestions.length > 0 ? (
              <details className="mt-4">
                <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-foreground">
                  Recently reviewed suggestions ({reviewedSuggestions.length})
                </summary>
                <ul className="mt-3 divide-y divide-border text-sm">
                  {reviewedSuggestions.map((suggestion) => (
                    <li
                      key={suggestion.id}
                      className="flex flex-wrap items-start justify-between gap-2 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">{suggestion.name}</p>
                        <p className="text-xs text-muted">
                          Reviewed {formatAccountDate(suggestion.reviewed_at)}
                          {suggestion.admin_note
                            ? ` · ${suggestion.admin_note}`
                            : ""}
                        </p>
                      </div>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          suggestion.status === "approved"
                            ? "border-green-200 bg-green-50 text-green-800"
                            : "border-red-200 bg-red-50 text-red-700"
                        }`}
                      >
                        {suggestion.status === "approved"
                          ? "Approved"
                          : "Rejected"}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>

          <section className="rounded-xl border border-border bg-white p-5">
            <h2 className="text-base font-semibold">Create a category</h2>
            <p className="mt-1 text-sm text-muted">
              Add a top-level category or a subcategory under an existing
              top-level category. Slugs are used in public URLs and stay fixed.
            </p>
            <form action={createCategoryAction} className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-muted">
                  Name
                  <input
                    name="name"
                    required
                    minLength={2}
                    maxLength={80}
                    placeholder="e.g. Solar and Power Equipment"
                    aria-label="New category name"
                    className={`mt-1 ${inputClass}`}
                  />
                </label>
                <label className="block text-xs font-medium text-muted">
                  Slug (optional)
                  <input
                    name="slug"
                    maxLength={80}
                    placeholder="Derived from the name if blank"
                    aria-label="New category slug"
                    className={`mt-1 ${inputClass}`}
                  />
                </label>
                <label className="block text-xs font-medium text-muted">
                  Parent category
                  <select
                    name="parentId"
                    defaultValue=""
                    aria-label="Parent category"
                    className={`mt-1 ${inputClass}`}
                  >
                    <option value="">None — top-level category</option>
                    {topLevel.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                        {category.is_active ? "" : " (inactive)"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-muted">
                  Sort order
                  <input
                    name="sortOrder"
                    type="number"
                    defaultValue={0}
                    aria-label="New category sort order"
                    className={`mt-1 ${inputClass}`}
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-muted">
                Tagline (optional)
                <input
                  name="tagline"
                  maxLength={120}
                  placeholder="Short label shown on the homepage grid"
                  aria-label="New category tagline"
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <label className="block text-xs font-medium text-muted">
                Description (optional)
                <textarea
                  name="description"
                  rows={2}
                  maxLength={600}
                  placeholder="Explain what buyers will find in this category."
                  aria-label="New category description"
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <button
                type="submit"
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
              >
                Create category
              </button>
            </form>
          </section>

          <section className="rounded-xl border border-border bg-white p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Manage categories</h2>
                <p className="mt-1 text-sm text-muted">
                  Deactivated categories and subcategories are hidden from the
                  public site and cannot be used for new listings. Existing
                  listings are preserved.
                </p>
              </div>
              <p className="text-sm text-muted">
                {categories.length} categories · {activeCount} active
              </p>
            </div>

            {categories.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-border bg-gray-50 p-6 text-center text-sm text-muted">
                No categories exist yet. Create the first one above.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {topLevel.map((category) => {
                  const children = categories.filter(
                    (child) => child.parent_id === category.id
                  );
                  return (
                    <div
                      key={category.id}
                      className="rounded-xl border border-border p-4"
                    >
                      <CategoryEditor category={category} parentName={null} />
                      {children.length > 0 ? (
                        <div className="mt-3 space-y-2 border-l-2 border-primary/20 pl-3">
                          {children.map((child) => (
                            <CategoryEditor
                              key={child.id}
                              category={child}
                              parentName={category.name}
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
                {categories.some(
                  (category) =>
                    category.parent_id !== null &&
                    !categoryById.has(category.parent_id)
                ) ? (
                  <div className="rounded-xl border border-border p-4">
                    <p className="mb-2 text-xs font-semibold text-muted">
                      Subcategories with a missing parent
                    </p>
                    <div className="space-y-2">
                      {categories
                        .filter(
                          (category) =>
                            category.parent_id !== null &&
                            !categoryById.has(category.parent_id)
                        )
                        .map((child) => (
                          <CategoryEditor
                            key={child.id}
                            category={child}
                            parentName={null}
                          />
                        ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
