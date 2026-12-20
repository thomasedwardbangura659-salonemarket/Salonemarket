import type { Metadata } from "next";
import { FormAlert } from "@/components/account/FormAlert";
import { requireAdminPermission } from "@/lib/admin-permissions";
import {
  createLocalityAction,
  toggleLocalityAction,
  updateLocalityAction,
} from "../actions";

export const metadata: Metadata = {
  title: "Locations — Founder Admin",
  description:
    "Manage the districts, towns and communities used across CTMarket.",
};

const ERROR_MESSAGES: Record<string, string> = {
  unauthorised: "You do not have permission for that action.",
  invalid: "That request was invalid. Check the name and type and try again.",
  "not-found": "That district or locality could not be found.",
  duplicate:
    "A town or community with that name already exists in this district.",
  "invalid-choice": "Choose a valid town or community type.",
  migration:
    "Location management needs the latest database migration. Apply supabase/migrations/20261214120000_locations.sql first.",
  unknown: "The change could not be saved. Please try again.",
};

const KIND_OPTIONS = [
  { value: "city", label: "City" },
  { value: "town", label: "Town" },
  { value: "community", label: "Community" },
  { value: "village", label: "Village" },
  { value: "neighbourhood", label: "Neighbourhood" },
];

const inputClass =
  "w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark";

type DistrictRow = {
  id: string;
  slug: string;
  name: string;
  province: string;
  capital: string;
  sort_order: number;
  is_active: boolean;
};

type LocalityRow = {
  id: string;
  district_id: string;
  slug: string;
  name: string;
  kind: string;
  aliases: string[];
  is_active: boolean;
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function kindLabel(kind: string): string {
  return (
    KIND_OPTIONS.find((option) => option.value === kind)?.label ?? kind
  );
}

export default async function AdminLocationsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireAdminPermission("location_management");

  const created = firstParam(params.created) === "1";
  const updated = firstParam(params.updated) === "1";
  const errorParam = firstParam(params.error);

  const [districtResult, localityResult] = await Promise.all([
    supabase
      .from("districts")
      .select("id, slug, name, province, capital, sort_order, is_active")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("localities")
      .select("id, district_id, slug, name, kind, aliases, is_active")
      .order("name", { ascending: true }),
  ]);

  const unavailable =
    districtResult.error?.code === "42P01" ||
    districtResult.error?.code === "PGRST205" ||
    districtResult.error?.code === "42703" ||
    localityResult.error?.code === "42P01" ||
    localityResult.error?.code === "PGRST205" ||
    localityResult.error?.code === "42703";

  const districts = (districtResult.data ?? []) as DistrictRow[];
  const localities = (localityResult.data ?? []) as LocalityRow[];

  const localitiesByDistrict = new Map<string, LocalityRow[]>();
  for (const locality of localities) {
    const list = localitiesByDistrict.get(locality.district_id) ?? [];
    list.push(locality);
    localitiesByDistrict.set(locality.district_id, list);
  }
  const activeLocalities = localities.filter(
    (locality) => locality.is_active
  ).length;

  return (
    <div className="space-y-4">
      {created ? (
        <FormAlert tone="success">
          Town or community added to the district.
        </FormAlert>
      ) : null}
      {updated ? (
        <FormAlert tone="success">Location updated.</FormAlert>
      ) : null}
      {ERROR_MESSAGES[errorParam] ? (
        <FormAlert tone="error">{ERROR_MESSAGES[errorParam]}</FormAlert>
      ) : null}

      {unavailable ? (
        <FormAlert tone="warning">
          Location management is not set up yet. Apply{" "}
          <code className="font-mono text-xs">
            supabase/migrations/20261214120000_locations.sql
          </code>{" "}
          to enable it.
        </FormAlert>
      ) : (
        <>
          <section className="rounded-xl border border-border bg-white p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  Sierra Leone location coverage
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  All 16 districts are listed below. Add any missing towns,
                  cities, communities, villages or neighbourhoods to the
                  district they belong to — never assign a place to the wrong
                  district. Deactivated places are hidden from selection and
                  filters.
                </p>
              </div>
              <p className="text-sm text-muted">
                {districts.length} districts · {localities.length} places ·{" "}
                {activeLocalities} active
              </p>
            </div>
          </section>

          {districts.length === 0 ? (
            <FormAlert tone="warning">
              No districts were found. Apply the locations migration to seed
              the 16 districts of Sierra Leone.
            </FormAlert>
          ) : (
            <div className="space-y-3">
              {districts.map((district) => {
                const districtLocalities =
                  localitiesByDistrict.get(district.id) ?? [];
                const activeCount = districtLocalities.filter(
                  (locality) => locality.is_active
                ).length;
                return (
                  <details
                    key={district.id}
                    className="rounded-xl border border-border bg-white p-4"
                  >
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-semibold">
                          {district.name} District
                        </span>
                        <span className="ml-2 text-xs text-muted">
                          {district.province} Province
                          {district.capital
                            ? ` · Headquarters: ${district.capital}`
                            : ""}
                        </span>
                      </span>
                      <span className="text-xs text-muted">
                        {districtLocalities.length} places ({activeCount}{" "}
                        active)
                      </span>
                    </summary>

                    <form
                      action={createLocalityAction}
                      className="mt-4 grid gap-2 rounded-lg border border-border bg-gray-50/60 p-3 sm:grid-cols-[1fr_170px_auto]"
                    >
                      <input
                        type="hidden"
                        name="districtId"
                        value={district.id}
                      />
                      <label className="block text-xs font-medium text-muted">
                        Add a town, city or community
                        <input
                          name="name"
                          required
                          minLength={2}
                          maxLength={80}
                          placeholder={`New place in ${district.name}`}
                          aria-label={`New place in ${district.name} District`}
                          className={`mt-1 ${inputClass}`}
                        />
                      </label>
                      <label className="block text-xs font-medium text-muted">
                        Type
                        <select
                          name="kind"
                          defaultValue="town"
                          aria-label={`Type for new place in ${district.name} District`}
                          className={`mt-1 ${inputClass}`}
                        >
                          {KIND_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="flex items-end">
                        <button
                          type="submit"
                          className="w-full rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary-hover sm:w-auto"
                        >
                          Add place
                        </button>
                      </div>
                    </form>

                    {districtLocalities.length === 0 ? (
                      <p className="mt-3 rounded-lg border border-dashed border-border bg-gray-50 p-4 text-sm text-muted">
                        No places recorded for this district yet.
                      </p>
                    ) : (
                      <ul className="mt-3 divide-y divide-border">
                        {districtLocalities.map((locality) => (
                          <li key={locality.id} className="py-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-medium">
                                  {locality.name}
                                  <span className="ml-2 rounded-full border border-border bg-gray-50 px-2 py-0.5 text-xs font-normal text-muted">
                                    {kindLabel(locality.kind)}
                                  </span>
                                </p>
                                <p className="mt-0.5 text-xs text-muted">
                                  Slug: {locality.slug}
                                  {locality.aliases.length > 0
                                    ? ` · Also known as: ${locality.aliases.join(", ")}`
                                    : ""}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                    locality.is_active
                                      ? "border-green-200 bg-green-50 text-green-800"
                                      : "border-gray-300 bg-gray-100 text-gray-600"
                                  }`}
                                >
                                  {locality.is_active ? "Active" : "Inactive"}
                                </span>
                                <form action={toggleLocalityAction}>
                                  <input
                                    type="hidden"
                                    name="localityId"
                                    value={locality.id}
                                  />
                                  <input
                                    type="hidden"
                                    name="active"
                                    value={locality.is_active ? "false" : "true"}
                                  />
                                  <button
                                    type="submit"
                                    className={
                                      locality.is_active
                                        ? "rounded-md border border-border bg-white px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:border-red-200 hover:text-red-700"
                                        : "rounded-md border border-primary bg-white px-2.5 py-1 text-xs font-semibold text-primary-text transition-colors hover:bg-primary-light"
                                    }
                                  >
                                    {locality.is_active
                                      ? "Deactivate"
                                      : "Activate"}
                                  </button>
                                </form>
                              </div>
                            </div>

                            <details className="mt-2">
                              <summary className="cursor-pointer text-xs font-semibold text-primary-text hover:text-primary-text-hover">
                                Edit place
                              </summary>
                              <form
                                action={updateLocalityAction}
                                className="mt-2 flex flex-wrap items-end gap-2"
                              >
                                <input
                                  type="hidden"
                                  name="localityId"
                                  value={locality.id}
                                />
                                <label className="min-w-0 flex-1 text-xs font-medium text-muted">
                                  Name
                                  <input
                                    name="name"
                                    required
                                    minLength={2}
                                    maxLength={80}
                                    defaultValue={locality.name}
                                    aria-label={`Name for ${locality.name} in ${district.name}`}
                                    className={`mt-1 ${inputClass}`}
                                  />
                                </label>
                                <label className="block text-xs font-medium text-muted">
                                  Type
                                  <select
                                    name="kind"
                                    defaultValue={locality.kind}
                                    aria-label={`Type for ${locality.name} in ${district.name}`}
                                    className={`mt-1 ${inputClass}`}
                                  >
                                    {KIND_OPTIONS.map((option) => (
                                      <option
                                        key={option.value}
                                        value={option.value}
                                      >
                                        {option.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <button
                                  type="submit"
                                  className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary-hover"
                                >
                                  Save
                                </button>
                              </form>
                            </details>
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
