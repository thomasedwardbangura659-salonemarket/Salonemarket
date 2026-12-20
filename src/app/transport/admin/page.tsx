import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import StatCard from "@/components/admin/StatCard";
import AdminLiveMapClient from "@/components/transport/AdminLiveMapClient";
import CategoryIcon from "@/components/transport/CategoryIcon";
import { requireAdminPermission } from "@/lib/admin-permissions";
import { getActiveDistricts, getTransportCategories } from "@/lib/transport/data";
import {
  formatAgeShort,
  formatDistanceMeters,
  formatDurationSeconds,
} from "@/lib/transport/geo";
import { isTransportMigrationMissing } from "@/lib/transport/errors";
import {
  driverStatusLabel,
  driverStatusTone,
  formatDateTime,
  tripStatusLabel,
  tripStatusTone,
} from "@/lib/transport/labels";
import { buildWhatsAppLink, formatPhoneForDisplay } from "@/lib/transport/phone";
import { DRIVER_DOCUMENTS_BUCKET, isDriverDocumentPath } from "@/lib/transport/storage";
import {
  DEFAULT_TRANSPORT_SETTINGS,
  type AdminAuditLogEntry,
  type AdminDriverRecord,
  type AdminOverview,
  type AdminReport,
  type AdminTripHistoryRecord,
  type TransportSettings,
} from "@/lib/transport/types";
import {
  purgeExpiredDataAction,
  resolveReportAction,
  reviewDriverAction,
  setCategoryActiveAction,
  updateSettingsAction,
} from "./actions";

export const metadata: Metadata = {
  title: "Transport control — Founder Admin",
  description: "Driver verification, live fleet monitoring, trip oversight and reporting for CITYMarket Transport.",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const TAB_KEYS = [
  "overview",
  "verification",
  "live",
  "trips",
  "reports",
  "settings",
  "audit",
] as const;
type TabKey = (typeof TAB_KEYS)[number];

const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "verification", label: "Driver verification" },
  { key: "live", label: "Live fleet" },
  { key: "trips", label: "Trip history" },
  { key: "reports", label: "Reports" },
  { key: "settings", label: "Settings & retention" },
  { key: "audit", label: "Audit log" },
];

const DRIVER_STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "pending", label: "Pending verification" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
  { value: "suspended", label: "Suspended" },
];

const TRIP_STATUSES = [
  "REQUESTED",
  "ACCEPTED",
  "DRIVER_EN_ROUTE",
  "ARRIVED_AT_PICKUP",
  "TRIP_STARTED",
  "STOP_REACHED",
  "TRIP_COMPLETED",
  "CANCELLED",
];

const REPORT_STATUSES = ["open", "reviewing", "resolved", "dismissed"];

const REPORT_CATEGORY_LABELS: Record<string, string> = {
  safety: "Safety",
  driver_behaviour: "Driver behaviour",
  passenger_behaviour: "Passenger behaviour",
  vehicle: "Vehicle",
  fare: "Fare",
  other: "Other",
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  "transport.fleet.viewed": "Viewed live fleet map",
  "transport.driver.approved": "Approved driver",
  "transport.driver.rejected": "Rejected driver",
  "transport.driver.suspended": "Suspended driver",
  "transport.driver.reinstated": "Reinstated driver",
  "transport.driver.forced_offline": "Forced driver offline",
  "transport.trip_history.viewed": "Viewed trip history",
  "transport.location_history.viewed": "Viewed driver location history",
  "transport.report.updated": "Updated report",
  "transport.category.updated": "Updated vehicle category",
  "transport.settings.updated": "Updated transport settings",
  "transport.data.purged": "Purged expired transport data",
};

const NOTICES: Record<string, string> = {
  "driver-approved": "Driver approved. They can now go online and accept trips.",
  "driver-rejected": "Driver application rejected. The reason was saved for the driver.",
  "driver-suspended": "Driver suspended, forced offline, and any active trip cancelled.",
  "driver-reinstated": "Driver reinstated. They can go online again once their account is cleared.",
  "driver-offline": "Driver forced offline.",
  "report-updated": "Report updated.",
  "category-updated": "Vehicle category updated.",
  "settings-updated": "Transport settings saved.",
  purged: "Expired transport data purged according to the retention settings.",
};

const ERRORS: Record<string, string> = {
  unauthorised: "You do not have permission to manage transport.",
  invalid: "That request was invalid.",
  "not-found": "That record could not be found.",
  "invalid-choice": "That action is not allowed for this record right now.",
  migration:
    "Transport needs the latest CITYMarket database migration (supabase/migrations/20261219120000_transport.sql).",
  unknown: "The change could not be saved. Please try again.",
};

const SETTING_FIELDS: { key: keyof TransportSettings; label: string; hint: string }[] = [
  {
    key: "stale_after_seconds",
    label: "Stale availability (seconds)",
    hint: "Drivers are shown offline after this long without a heartbeat (30–600).",
  },
  {
    key: "location_stale_seconds",
    label: "Stale location (seconds)",
    hint: "A GPS fix older than this is never shown as live (10–300).",
  },
  {
    key: "online_update_interval_seconds",
    label: "Online publish interval (seconds)",
    hint: "How often online drivers publish their location (5–120).",
  },
  {
    key: "trip_update_interval_seconds",
    label: "Active trip publish interval (seconds)",
    hint: "How often drivers publish their location during a trip (2–60).",
  },
  {
    key: "default_radius_m",
    label: "Default search radius (metres)",
    hint: "Nearby driver search radius used by default (500–50,000).",
  },
  {
    key: "max_radius_m",
    label: "Maximum search radius (metres)",
    hint: "Largest radius passengers can search (1,000–100,000).",
  },
  {
    key: "max_intermediate_stops",
    label: "Maximum intermediate stops",
    hint: "Stops allowed between pickup and destination (0–20).",
  },
  {
    key: "location_retention_days",
    label: "Driver location history retention (days)",
    hint: "Driver GPS history older than this is purged (1–365).",
  },
  {
    key: "passenger_location_hours",
    label: "Passenger location retention (hours)",
    hint: "Passenger trip locations older than this are purged (1–168).",
  },
  {
    key: "otp_ttl_seconds",
    label: "Driver OTP validity (seconds)",
    hint: "How long a driver login code stays valid (60–900).",
  },
  {
    key: "otp_max_attempts",
    label: "OTP maximum attempts",
    hint: "Wrong-code attempts before a code is locked (3–10).",
  },
  {
    key: "otp_max_per_hour",
    label: "OTP requests per hour",
    hint: "Login codes a driver can request per hour (1–20).",
  },
  {
    key: "session_days",
    label: "Driver session length (days)",
    hint: "How long a remembered driver session lasts (1–90).",
  },
];

const inputClass =
  "w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark";
const reasonInputClass =
  "min-w-0 flex-1 rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark";
const primaryButtonClass =
  "rounded-lg border border-primary bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover";
const secondaryButtonClass =
  "rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover";
const dangerButtonClass =
  "rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100";

type AdminSupabase = Awaited<
  ReturnType<typeof requireAdminPermission>
>["supabase"];

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanTerm(value: string | string[] | undefined): string {
  return firstParam(value)
    .replace(/[^a-zA-Z0-9\s'-]/g, "")
    .trim()
    .slice(0, 80);
}

function parseDateParam(value: string): string | null {
  if (!DATE_PATTERN.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function tabHref(tab: TabKey): string {
  return `/transport/admin?tab=${tab}`;
}

async function signedDocumentUrl(
  supabase: AdminSupabase,
  path: string
): Promise<string | null> {
  try {
    const { data, error } = await supabase.storage
      .from(DRIVER_DOCUMENTS_BUCKET)
      .createSignedUrl(path, 120);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

function ReturnFields({
  tab,
  driverStatus,
  query,
  category,
  district,
  reportStatus,
  tripStatus,
}: {
  tab: TabKey;
  driverStatus?: string;
  query?: string;
  category?: string;
  district?: string;
  reportStatus?: string;
  tripStatus?: string;
}) {
  return (
    <>
      <input type="hidden" name="returnTab" value={tab} />
      {driverStatus ? <input type="hidden" name="returnStatus" value={driverStatus} /> : null}
      {query ? <input type="hidden" name="returnQuery" value={query} /> : null}
      {category ? <input type="hidden" name="returnCategory" value={category} /> : null}
      {district ? <input type="hidden" name="returnDistrict" value={district} /> : null}
      {reportStatus ? (
        <input type="hidden" name="returnReportStatus" value={reportStatus} />
      ) : null}
      {tripStatus ? <input type="hidden" name="returnTripStatus" value={tripStatus} /> : null}
    </>
  );
}

export default async function TransportAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireAdminPermission("transport_verification");

  const tabParam = firstParam(params.tab);
  const tab: TabKey = (TAB_KEYS as readonly string[]).includes(tabParam)
    ? (tabParam as TabKey)
    : "overview";

  const notice = NOTICES[firstParam(params.notice)] ?? null;
  const errorToken = firstParam(params.error);
  const errorMessage = ERRORS[errorToken] ?? null;
  const errorDetail = cleanTerm(params.detail);

  const driverStatusParam = firstParam(params.status);
  const driverStatus = DRIVER_STATUS_FILTERS.some((item) => item.value === driverStatusParam)
    ? driverStatusParam
    : "";
  const driverQuery = cleanTerm(params.q);
  const categoryParam = firstParam(params.category);
  const categoryFilter = UUID_PATTERN.test(categoryParam) ? categoryParam : "";
  const districtParam = firstParam(params.district);
  const districtFilter = UUID_PATTERN.test(districtParam) ? districtParam : "";
  const reportStatusParam = firstParam(params.reportStatus);
  const reportStatusFilter = REPORT_STATUSES.includes(reportStatusParam)
    ? reportStatusParam
    : "";
  const tripStatusParam = firstParam(params.tripStatus);
  const tripStatusFilter = TRIP_STATUSES.includes(tripStatusParam) ? tripStatusParam : "";
  const tripFromParam = firstParam(params.from);
  const tripToParam = firstParam(params.to);
  const tripFrom = parseDateParam(tripFromParam);
  const tripToRaw = parseDateParam(tripToParam);
  const tripTo = tripToRaw
    ? new Date(Date.parse(tripToRaw) + 24 * 60 * 60 * 1000 - 1).toISOString()
    : null;

  const [overviewResult, categories, districts] = await Promise.all([
    supabase.rpc("transport_admin_overview"),
    getTransportCategories({ includeInactive: true, supabase }),
    getActiveDistricts(),
  ]);

  if (isTransportMigrationMissing(overviewResult.error)) {
    return (
      <FormAlert tone="warning">
        Transport administration needs the latest database migration. Apply{" "}
        <code className="font-mono text-xs">
          supabase/migrations/20261219120000_transport.sql
        </code>{" "}
        to enable driver verification, live fleet monitoring and reporting.
      </FormAlert>
    );
  }

  const overview = (overviewResult.data ?? null) as AdminOverview | null;
  const settings: TransportSettings = overview?.settings ?? DEFAULT_TRANSPORT_SETTINGS;

  return (
    <div className="space-y-4">
      {notice ? <FormAlert tone="success">{notice}</FormAlert> : null}
      {errorMessage ? (
        <FormAlert tone="error">
          {errorMessage}
          {errorDetail ? ` ${errorDetail}` : ""}
        </FormAlert>
      ) : null}
      {!overview ? (
        <FormAlert tone="warning">
          The transport overview could not be loaded. Refresh the page to try again.
        </FormAlert>
      ) : null}

      <nav
        aria-label="Transport admin sections"
        className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-white p-1"
      >
        {TABS.map((item) => {
          const active = item.key === tab;
          return (
            <Link
              key={item.key}
              href={tabHref(item.key)}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-primary-light text-primary-text"
                  : "text-muted hover:bg-gray-50 hover:text-foreground"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {tab === "overview" && overview ? (
        <OverviewTab overview={overview} />
      ) : null}

      {tab === "verification" ? (
        <VerificationTab
          supabase={supabase}
          categories={categories}
          districts={districts}
          status={driverStatus}
          categoryFilter={categoryFilter}
          districtFilter={districtFilter}
          query={driverQuery}
        />
      ) : null}

      {tab === "live" ? (
        <div className="space-y-3">
          <FormAlert tone="info">
            Live fleet and location-history views are restricted to authorised
            transport administrators and are recorded in the transport audit
            log. Passenger positions are only shown while the passenger has
            explicitly granted sharing for an active trip.
          </FormAlert>
          <AdminLiveMapClient categories={categories} districts={districts} />
        </div>
      ) : null}

      {tab === "trips" ? (
        <TripHistoryTab
          supabase={supabase}
          status={tripStatusFilter}
          fromParam={tripFromParam}
          toParam={tripToParam}
          from={tripFrom}
          to={tripTo}
        />
      ) : null}

      {tab === "reports" ? (
        <ReportsTab supabase={supabase} status={reportStatusFilter} />
      ) : null}

      {tab === "settings" ? (
        <SettingsTab
          settings={settings}
          categories={categories}
          overview={overview}
        />
      ) : null}

      {tab === "audit" ? <AuditTab supabase={supabase} /> : null}
    </div>
  );
}

function OverviewTab({ overview }: { overview: AdminOverview }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Pending verification"
          value={overview.drivers.pending}
          hint="Driver applications waiting for face verification"
        />
        <StatCard
          label="Verified drivers"
          value={overview.drivers.verified}
          hint="Approved to go online and accept trips"
        />
        <StatCard
          label="Online now"
          value={overview.online_drivers}
          hint="Verified drivers with a fresh heartbeat"
        />
        <StatCard
          label="Live GPS fixes"
          value={overview.live_locations}
          hint="Sharing drivers with a fresh position"
        />
        <StatCard
          label="Active trips"
          value={overview.trips.active}
          hint="Accepted or in progress"
        />
        <StatCard
          label="Open requests"
          value={overview.trips.requested}
          hint="Waiting for a driver to accept"
        />
        <StatCard
          label="Completed today"
          value={overview.trips.completed_today}
          hint={`${overview.trips.total} trips recorded in total`}
        />
        <StatCard
          label="Cancelled today"
          value={overview.trips.cancelled_today}
          hint="Cancelled by passenger, driver or founder"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-white p-5">
          <h2 className="text-base font-semibold">Driver roster</h2>
          <ul className="mt-3 divide-y divide-border text-sm">
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Pending verification</span>
              <span className="font-semibold tabular-nums">{overview.drivers.pending}</span>
            </li>
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Verified</span>
              <span className="font-semibold tabular-nums">{overview.drivers.verified}</span>
            </li>
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Rejected</span>
              <span className="font-semibold tabular-nums">{overview.drivers.rejected}</span>
            </li>
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Suspended</span>
              <span className="font-semibold tabular-nums">{overview.drivers.suspended}</span>
            </li>
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Total registered drivers</span>
              <span className="font-semibold tabular-nums">{overview.drivers.total}</span>
            </li>
          </ul>
          <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
            <Link href={tabHref("verification")} className="text-primary-text hover:text-primary-text-hover">
              Review driver applications →
            </Link>
            <Link href={tabHref("live")} className="text-primary-text hover:text-primary-text-hover">
              Open live fleet →
            </Link>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-white p-5">
          <h2 className="text-base font-semibold">Reports &amp; categories</h2>
          <ul className="mt-3 divide-y divide-border text-sm">
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Open reports</span>
              <span className="font-semibold tabular-nums">{overview.reports.open}</span>
            </li>
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Reports under review</span>
              <span className="font-semibold tabular-nums">{overview.reports.reviewing}</span>
            </li>
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Resolved or dismissed reports</span>
              <span className="font-semibold tabular-nums">{overview.reports.resolved}</span>
            </li>
            <li className="flex items-center justify-between gap-3 py-2">
              <span>Active vehicle categories</span>
              <span className="font-semibold tabular-nums">
                {overview.categories.active} / {overview.categories.total}
              </span>
            </li>
          </ul>
          <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
            <Link href={tabHref("reports")} className="text-primary-text hover:text-primary-text-hover">
              Open reports →
            </Link>
            <Link href={tabHref("settings")} className="text-primary-text hover:text-primary-text-hover">
              Categories &amp; retention →
            </Link>
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-border bg-white p-5">
        <h2 className="text-base font-semibold">Monitoring quick links</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Link
            href={tabHref("live")}
            className="rounded-lg border border-dashed border-border bg-gray-50 p-4 transition-colors hover:border-primary/40"
          >
            <p className="text-sm font-semibold">Live fleet map</p>
            <p className="mt-1 text-xs text-muted">
              Online vehicle positions, active trips, stops and consented
              passenger locations.
            </p>
          </Link>
          <Link
            href={tabHref("trips")}
            className="rounded-lg border border-dashed border-border bg-gray-50 p-4 transition-colors hover:border-primary/40"
          >
            <p className="text-sm font-semibold">Trip history</p>
            <p className="mt-1 text-xs text-muted">
              Search completed, cancelled and active trips by status and date.
            </p>
          </Link>
          <Link
            href={tabHref("audit")}
            className="rounded-lg border border-dashed border-border bg-gray-50 p-4 transition-colors hover:border-primary/40"
          >
            <p className="text-sm font-semibold">Audit log</p>
            <p className="mt-1 text-xs text-muted">
              Every transport administrative action and sensitive location
              view.
            </p>
          </Link>
        </div>
      </section>
    </div>
  );
}

async function VerificationTab({
  supabase,
  categories,
  districts,
  status,
  categoryFilter,
  districtFilter,
  query,
}: {
  supabase: AdminSupabase;
  categories: Awaited<ReturnType<typeof getTransportCategories>>;
  districts: Awaited<ReturnType<typeof getActiveDistricts>>;
  status: string;
  categoryFilter: string;
  districtFilter: string;
  query: string;
}) {
  const { data, error } = await supabase.rpc("transport_admin_list_drivers", {
    p_status: status || null,
    p_category_id: categoryFilter || null,
    p_district_id: districtFilter || null,
    p_query: query || null,
  });
  const drivers = ((data as { drivers?: AdminDriverRecord[] } | null)?.drivers ?? []) as AdminDriverRecord[];

  const faceUrls = new Map<string, string>();
  const vehicleUrls = new Map<string, string>();

  await Promise.all(
    drivers.flatMap((driver) => {
      const jobs: Promise<void>[] = [];
      const facePath = driver.verification?.face_photo_path ?? "";
      if (facePath && isDriverDocumentPath(facePath, driver.user_id)) {
        jobs.push(
          signedDocumentUrl(supabase, facePath).then((url) => {
            if (url) faceUrls.set(driver.id, url);
          })
        );
      }
      const vehiclePath = driver.vehicle?.photo_path ?? "";
      if (vehiclePath && isDriverDocumentPath(vehiclePath, driver.user_id)) {
        jobs.push(
          signedDocumentUrl(supabase, vehiclePath).then((url) => {
            if (url) vehicleUrls.set(driver.id, url);
          })
        );
      }
      return jobs;
    })
  );

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Driver verification</h2>
            <p className="mt-1 text-sm text-muted">
              Review each driver&apos;s face photograph and vehicle details before
              approving them to appear to passengers. Identity photographs are
              private and shown with short-lived signed links.
            </p>
          </div>
          <p className="text-sm text-muted">
            {drivers.length} {drivers.length === 1 ? "driver" : "drivers"}
          </p>
        </div>

        <form method="get" className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <input type="hidden" name="tab" value="verification" />
          <select name="status" defaultValue={status} aria-label="Status filter" className={inputClass}>
            {DRIVER_STATUS_FILTERS.map((item) => (
              <option key={item.value || "all"} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <select name="category" defaultValue={categoryFilter} aria-label="Category filter" className={inputClass}>
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          <select name="district" defaultValue={districtFilter} aria-label="District filter" className={inputClass}>
            <option value="">All districts</option>
            {districts.map((district) => (
              <option key={district.id} value={district.id}>
                {district.name}
              </option>
            ))}
          </select>
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Name, phone or registration"
            aria-label="Search drivers"
            className={inputClass}
          />
          <div className="flex gap-2">
            <button type="submit" className={secondaryButtonClass}>
              Filter
            </button>
            <Link
              href="/transport/admin?tab=verification"
              className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          </div>
        </form>
      </section>

      {error ? (
        <FormAlert tone="warning">
          Driver records could not be loaded. Refresh the page to try again.
        </FormAlert>
      ) : null}

      {!error && drivers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">No drivers found</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {query || status || categoryFilter || districtFilter
              ? "No drivers match these filters."
              : "Registered drivers will appear here for verification."}
          </p>
        </div>
      ) : null}

      <div className="space-y-4">
        {drivers.map((driver) => {
          const faceUrl = faceUrls.get(driver.id) ?? null;
          const vehicleUrl = vehicleUrls.get(driver.id) ?? null;
          const facePath = driver.verification?.face_photo_path ?? "";
          const vehiclePath = driver.vehicle?.photo_path ?? "";
          const canApprove = driver.status === "pending" || driver.status === "rejected";
          const canReject = driver.status === "pending";
          const canSuspend = driver.status !== "suspended";
          const canReinstate = driver.status === "suspended";
          const canForceOffline = driver.online;

          return (
            <article key={driver.id} className="rounded-xl border border-border bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold">{driver.full_name}</h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${driverStatusTone(
                        driver.status
                      )}`}
                    >
                      {driverStatusLabel(driver.status)}
                    </span>
                    {driver.online ? (
                      <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-900">
                        Online
                      </span>
                    ) : null}
                    {driver.active_trip_id ? (
                      <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-semibold text-orange-900">
                        On a trip
                      </span>
                    ) : null}
                    {driver.suspended_account ? (
                      <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-900">
                        Account suspended
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {driver.vehicle?.category_name ?? "Vehicle"} ·{" "}
                    {driver.vehicle?.registration_number ?? "No registration"} ·{" "}
                    {driver.district_name}
                  </p>
                </div>
                <p className="text-xs text-muted">
                  Applied {formatDateTime(driver.created_at)}
                </p>
              </div>

              <div className="mt-4 flex flex-col gap-4 lg:flex-row">
                <div className="flex shrink-0 flex-wrap gap-3">
                  <figure>
                    {faceUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={faceUrl}
                        alt={`Private face photograph for ${driver.full_name}`}
                        className="h-36 w-36 rounded-lg border border-border object-cover"
                      />
                    ) : (
                      <div className="flex h-36 w-36 items-center justify-center rounded-lg border border-dashed border-border bg-gray-50 p-2 text-center text-[11px] leading-tight text-muted">
                        {facePath
                          ? "Face photograph preview is unavailable right now."
                          : "No face photograph submitted."}
                      </div>
                    )}
                    <figcaption className="mt-1 w-36 text-[11px] leading-tight text-muted">
                      Face photo · private, link expires shortly
                    </figcaption>
                  </figure>
                  <figure>
                    {vehicleUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={vehicleUrl}
                        alt={`Private vehicle photograph for ${driver.full_name}`}
                        className="h-36 w-36 rounded-lg border border-border object-cover"
                      />
                    ) : (
                      <div className="flex h-36 w-36 items-center justify-center rounded-lg border border-dashed border-border bg-gray-50 p-2 text-center text-[11px] leading-tight text-muted">
                        {vehiclePath
                          ? "Vehicle photograph preview is unavailable right now."
                          : "No vehicle photograph submitted."}
                      </div>
                    )}
                    <figcaption className="mt-1 w-36 text-[11px] leading-tight text-muted">
                      Vehicle photo · private, link expires shortly
                    </figcaption>
                  </figure>
                </div>

                <dl className="grid flex-1 gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted">WhatsApp number</dt>
                    <dd className="mt-0.5 font-medium">
                      <a
                        href={buildWhatsAppLink(driver.whatsapp_phone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary-text underline"
                      >
                        {formatPhoneForDisplay(driver.whatsapp_phone)}
                      </a>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Residential address</dt>
                    <dd className="mt-0.5 font-medium">{driver.residential_address}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Vehicle</dt>
                    <dd className="mt-0.5 font-medium">
                      {driver.vehicle
                        ? `${driver.vehicle.category_name} · ${driver.vehicle.registration_number}`
                        : "No vehicle on file"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Vehicle description</dt>
                    <dd className="mt-0.5 font-medium">
                      {driver.vehicle?.description || "Not provided"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Verification submitted</dt>
                    <dd className="mt-0.5 font-medium">
                      {formatDateTime(driver.verification?.submitted_at ?? driver.created_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Approved at</dt>
                    <dd className="mt-0.5 font-medium">
                      {formatDateTime(driver.verified_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Last heartbeat</dt>
                    <dd className="mt-0.5 font-medium">
                      {driver.last_heartbeat_at
                        ? formatDateTime(driver.last_heartbeat_at)
                        : "Never online"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Location sharing</dt>
                    <dd className="mt-0.5 font-medium">
                      {driver.location
                        ? `${driver.location.sharing ? "Sharing" : "Paused"} · ${
                            driver.location.age_seconds < 950
                              ? `${driver.location.age_seconds} s ago`
                              : formatAgeShort(driver.location.age_seconds)
                          }`
                        : "No location recorded"}
                    </dd>
                  </div>
                  {driver.status_note ? (
                    <div className="sm:col-span-2">
                      <dt className="text-muted">Latest note to driver</dt>
                      <dd className="mt-0.5 rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm">
                        {driver.status_note}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              <div className="mt-4 space-y-3 border-t border-border pt-4">
                <div className="flex flex-wrap items-start gap-2">
                  {canApprove ? (
                    <form action={reviewDriverAction} className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1">
                      <input type="hidden" name="driverId" value={driver.id} />
                      <input type="hidden" name="decision" value="approve" />
                      <ReturnFields
                        tab="verification"
                        driverStatus={status}
                        query={query}
                        category={categoryFilter}
                        district={districtFilter}
                      />
                      <input
                        type="text"
                        name="note"
                        maxLength={400}
                        placeholder="Approval note (optional)"
                        aria-label="Approval note"
                        className={reasonInputClass}
                      />
                      <button type="submit" className={primaryButtonClass}>
                        Approve driver
                      </button>
                    </form>
                  ) : null}
                  {canReject ? (
                    <form action={reviewDriverAction} className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1">
                      <input type="hidden" name="driverId" value={driver.id} />
                      <input type="hidden" name="decision" value="reject" />
                      <ReturnFields
                        tab="verification"
                        driverStatus={status}
                        query={query}
                        category={categoryFilter}
                        district={districtFilter}
                      />
                      <input
                        type="text"
                        name="note"
                        required
                        minLength={3}
                        maxLength={400}
                        placeholder="Reason for rejection (required)"
                        aria-label="Rejection reason"
                        className={reasonInputClass}
                      />
                      <button type="submit" className={dangerButtonClass}>
                        Reject
                      </button>
                    </form>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-start gap-2">
                  {canSuspend ? (
                    <form action={reviewDriverAction} className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1">
                      <input type="hidden" name="driverId" value={driver.id} />
                      <input type="hidden" name="decision" value="suspend" />
                      <ReturnFields
                        tab="verification"
                        driverStatus={status}
                        query={query}
                        category={categoryFilter}
                        district={districtFilter}
                      />
                      <input
                        type="text"
                        name="note"
                        required
                        minLength={3}
                        maxLength={400}
                        placeholder="Reason for suspension (required) — cancels active trips"
                        aria-label="Suspension reason"
                        className={reasonInputClass}
                      />
                      <button type="submit" className={secondaryButtonClass}>
                        Suspend
                      </button>
                    </form>
                  ) : null}
                  {canReinstate ? (
                    <form action={reviewDriverAction} className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1">
                      <input type="hidden" name="driverId" value={driver.id} />
                      <input type="hidden" name="decision" value="reinstate" />
                      <ReturnFields
                        tab="verification"
                        driverStatus={status}
                        query={query}
                        category={categoryFilter}
                        district={districtFilter}
                      />
                      <input
                        type="text"
                        name="note"
                        maxLength={400}
                        placeholder="Reinstatement note (optional)"
                        aria-label="Reinstatement note"
                        className={reasonInputClass}
                      />
                      <button type="submit" className={primaryButtonClass}>
                        Reinstate
                      </button>
                    </form>
                  ) : null}
                  {canForceOffline ? (
                    <form action={reviewDriverAction}>
                      <input type="hidden" name="driverId" value={driver.id} />
                      <input type="hidden" name="decision" value="force_offline" />
                      <ReturnFields
                        tab="verification"
                        driverStatus={status}
                        query={query}
                        category={categoryFilter}
                        district={districtFilter}
                      />
                      <button type="submit" className={secondaryButtonClass}>
                        Force offline
                      </button>
                    </form>
                  ) : null}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

async function TripHistoryTab({
  supabase,
  status,
  fromParam,
  toParam,
  from,
  to,
}: {
  supabase: AdminSupabase;
  status: string;
  fromParam: string;
  toParam: string;
  from: string | null;
  to: string | null;
}) {
  const { data, error } = await supabase.rpc("transport_admin_trip_history", {
    p_driver_id: null,
    p_passenger_id: null,
    p_status: status || null,
    p_from: from,
    p_to: to,
    p_limit: 100,
  });
  const trips = ((data as { trips?: AdminTripHistoryRecord[] } | null)?.trips ?? []) as AdminTripHistoryRecord[];

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Trip history</h2>
            <p className="mt-1 text-sm text-muted">
              Most recent 100 trips. Every trip-history view is recorded in the
              transport audit log.
            </p>
          </div>
          <p className="text-sm text-muted">
            {trips.length} {trips.length === 1 ? "trip" : "trips"}
          </p>
        </div>
        <form method="get" className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <input type="hidden" name="tab" value="trips" />
          <select name="tripStatus" defaultValue={status} aria-label="Trip status" className={inputClass}>
            <option value="">All statuses</option>
            {TRIP_STATUSES.map((item) => (
              <option key={item} value={item}>
                {tripStatusLabel(item)}
              </option>
            ))}
          </select>
          <label className="text-xs font-semibold text-muted">
            From
            <input type="date" name="from" defaultValue={DATE_PATTERN.test(fromParam) ? fromParam : ""} className={`mt-1 ${inputClass}`} />
          </label>
          <label className="text-xs font-semibold text-muted">
            To
            <input type="date" name="to" defaultValue={DATE_PATTERN.test(toParam) ? toParam : ""} className={`mt-1 ${inputClass}`} />
          </label>
          <div className="flex items-end gap-2 lg:col-span-2">
            <button type="submit" className={secondaryButtonClass}>
              Filter trips
            </button>
            <Link
              href="/transport/admin?tab=trips"
              className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          </div>
        </form>
      </section>

      {error ? (
        <FormAlert tone="warning">
          Trip history could not be loaded. Refresh the page to try again.
        </FormAlert>
      ) : null}

      {!error && trips.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">No trips found</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {status || from || to
              ? "No trips match these filters."
              : "Requested trips will appear here."}
          </p>
        </div>
      ) : null}

      <div className="space-y-3">
        {trips.map((trip) => (
          <article key={trip.id} className="rounded-xl border border-border bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tripStatusTone(
                      trip.status
                    )}`}
                  >
                    {tripStatusLabel(trip.status)}
                  </span>
                  <span className="text-xs text-muted">{trip.category_name}</span>
                  <span className="font-mono text-[11px] text-muted">
                    #{trip.id.slice(0, 8)}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-semibold">
                  {trip.pickup_name || "Pickup"} → {trip.destination_name || "Destination"}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Passenger: {trip.passenger_name}
                  {trip.passenger_phone ? ` · ${formatPhoneForDisplay(trip.passenger_phone)}` : ""} ·
                  Driver: {trip.driver_name ?? "Unassigned"}
                  {trip.driver_phone ? ` · ${formatPhoneForDisplay(trip.driver_phone)}` : ""}
                </p>
              </div>
              <div className="text-right text-xs text-muted">
                <p>Requested {formatDateTime(trip.requested_at)}</p>
                {trip.completed_at ? <p>Completed {formatDateTime(trip.completed_at)}</p> : null}
                {trip.cancelled_at ? <p>Cancelled {formatDateTime(trip.cancelled_at)}</p> : null}
              </div>
            </div>
            <p className="mt-2 text-xs text-muted">
              {trip.stop_count} {trip.stop_count === 1 ? "stop" : "stops"} ·{" "}
              {formatDistanceMeters(trip.total_distance_m)} ·{" "}
              {formatDurationSeconds(trip.total_duration_s)} · route via{" "}
              {trip.route_provider}
              {trip.cancel_reason ? ` · Reason: ${trip.cancel_reason}` : ""}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}

async function ReportsTab({
  supabase,
  status,
}: {
  supabase: AdminSupabase;
  status: string;
}) {
  const { data, error } = await supabase.rpc("transport_admin_list_reports", {
    p_status: status || null,
  });
  const reports = ((data as { reports?: AdminReport[] } | null)?.reports ?? []) as AdminReport[];

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Reports</h2>
            <p className="mt-1 text-sm text-muted">
              Safety, behaviour, vehicle and fare reports submitted by passengers
              and drivers. Triaging or resolving a report is recorded in the
              audit log.
            </p>
          </div>
          <p className="text-sm text-muted">
            {reports.length} {reports.length === 1 ? "report" : "reports"}
          </p>
        </div>
        <form method="get" className="mt-4 flex flex-wrap items-end gap-2">
          <input type="hidden" name="tab" value="reports" />
          <select name="reportStatus" defaultValue={status} aria-label="Report status" className={`${inputClass} max-w-xs`}>
            <option value="">All reports</option>
            {REPORT_STATUSES.map((item) => (
              <option key={item} value={item}>
                {item.charAt(0).toUpperCase() + item.slice(1)}
              </option>
            ))}
          </select>
          <button type="submit" className={secondaryButtonClass}>
            Filter reports
          </button>
          <Link
            href="/transport/admin?tab=reports"
            className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
          >
            Clear
          </Link>
        </form>
      </section>

      {error ? (
        <FormAlert tone="warning">
          Reports could not be loaded. Refresh the page to try again.
        </FormAlert>
      ) : null}

      {!error && reports.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">No reports found</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {status ? "No reports match this filter." : "Reports submitted by users will appear here."}
          </p>
        </div>
      ) : null}

      <div className="space-y-4">
        {reports.map((report) => (
          <article key={report.id} className="rounded-xl border border-border bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold">
                    {REPORT_CATEGORY_LABELS[report.category] ?? report.category.replace(/_/g, " ")}
                  </h3>
                  <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-800">
                    {report.status.charAt(0).toUpperCase() + report.status.slice(1)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted">
                  Reported {formatDateTime(report.created_at)} by{" "}
                  {report.reporter_name || "Unknown user"}
                  {report.reporter_email ? ` (${report.reporter_email})` : ""}
                </p>
              </div>
              <p className="font-mono text-[11px] text-muted">#{report.id.slice(0, 8)}</p>
            </div>

            <p className="mt-3 whitespace-pre-line rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm leading-relaxed">
              {report.description}
            </p>

            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-muted">Driver</dt>
                <dd className="mt-0.5 font-medium">
                  {report.driver_name ?? "Not linked"}
                  {report.driver_status ? ` · ${driverStatusLabel(report.driver_status)}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Driver phone</dt>
                <dd className="mt-0.5 font-medium">
                  {report.driver_phone ? formatPhoneForDisplay(report.driver_phone) : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Trip</dt>
                <dd className="mt-0.5 font-medium">
                  {report.trip_id
                    ? `#${report.trip_id.slice(0, 8)}${report.trip_status ? ` · ${tripStatusLabel(report.trip_status)}` : ""}`
                    : "Not linked"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Resolved</dt>
                <dd className="mt-0.5 font-medium">
                  {report.resolved_at
                    ? `${formatDateTime(report.resolved_at)}${report.resolved_by_name ? ` by ${report.resolved_by_name}` : ""}`
                    : "Not yet"}
                </dd>
              </div>
            </dl>

            {report.resolution_note ? (
              <p className="mt-2 text-xs text-muted">
                Resolution note: <span className="text-foreground">{report.resolution_note}</span>
              </p>
            ) : null}

            <form action={resolveReportAction} className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <input type="hidden" name="reportId" value={report.id} />
              <ReturnFields tab="reports" reportStatus={status} />
              <select
                name="status"
                defaultValue={report.status}
                aria-label="New report status"
                className={`${inputClass} sm:max-w-[12rem]`}
              >
                {REPORT_STATUSES.map((item) => (
                  <option key={item} value={item}>
                    {item.charAt(0).toUpperCase() + item.slice(1)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                name="note"
                maxLength={1000}
                placeholder="Resolution or triage note"
                aria-label="Resolution note"
                className={reasonInputClass}
              />
              <button type="submit" className={primaryButtonClass}>
                Update report
              </button>
            </form>
          </article>
        ))}
      </div>
    </div>
  );
}

function SettingsTab({
  settings,
  categories,
  overview,
}: {
  settings: TransportSettings;
  categories: { id: string; slug: string; name: string; description: string; icon: string; colour: string; seat_capacity: number; is_active: boolean }[];
  overview: AdminOverview | null;
}) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5">
        <h2 className="text-base font-semibold">Location, GPS and OTP settings</h2>
        <p className="mt-1 text-sm text-muted">
          These values control how often drivers publish GPS, when positions are
          treated as stale, how long data is retained and how driver OTP login
          behaves. Changes take effect for the next heartbeat or request.
        </p>
        <form action={updateSettingsAction} className="mt-4 space-y-4">
          <ReturnFields tab="settings" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {SETTING_FIELDS.map((item) => (
              <label key={item.key} className="block text-sm">
                <span className="font-medium">{item.label}</span>
                <input
                  type="number"
                  name={item.key}
                  defaultValue={settings[item.key]}
                  min={0}
                  max={1000000}
                  step={1}
                  required
                  className={`mt-1 ${inputClass}`}
                />
                <span className="mt-1 block text-xs text-muted">{item.hint}</span>
              </label>
            ))}
          </div>
          <button type="submit" className={primaryButtonClass}>
            Save settings
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <h2 className="text-base font-semibold">Vehicle categories</h2>
        <p className="mt-1 text-sm text-muted">
          Disabling a category hides it from new driver registrations and new
          trip requests. Existing trips are not affected.
        </p>
        <ul className="mt-4 divide-y divide-border">
          {categories.map((category) => (
            <li key={category.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-start gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
                  style={{ backgroundColor: category.colour || "#f97316" }}
                >
                  <CategoryIcon icon={category.icon} className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold">
                    {category.name}{" "}
                    <span
                      className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        category.is_active
                          ? "bg-green-100 text-green-900"
                          : "bg-gray-100 text-gray-800"
                      }`}
                    >
                      {category.is_active ? "Enabled" : "Disabled"}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {category.slug} · seats {category.seat_capacity} · {category.description}
                  </p>
                </div>
              </div>
              <form action={setCategoryActiveAction}>
                <input type="hidden" name="categoryId" value={category.id} />
                <input type="hidden" name="active" value={category.is_active ? "false" : "true"} />
                <ReturnFields tab="settings" />
                <button
                  type="submit"
                  className={category.is_active ? secondaryButtonClass : primaryButtonClass}
                >
                  {category.is_active ? "Disable category" : "Enable category"}
                </button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <h2 className="text-base font-semibold">Retention &amp; data purge</h2>
        <p className="mt-1 text-sm text-muted">
          Driver location history is kept for{" "}
          <strong>{settings.location_retention_days} days</strong>. Passenger trip
          locations are kept for{" "}
          <strong>{settings.passenger_location_hours} hours</strong>. Expired
          driver sessions and OTP codes are removed after one day.
          {overview ? ` Total trips on record: ${overview.trips.total}.` : ""}
        </p>
        <p className="mt-2 text-xs text-muted">
          Purging deletes rows older than the retention windows above and records
          the counts in the audit log. It cannot be undone.
        </p>
        <form action={purgeExpiredDataAction} className="mt-3">
          <ReturnFields tab="settings" />
          <button type="submit" className={secondaryButtonClass}>
            Purge expired transport data now
          </button>
        </form>
      </section>
    </div>
  );
}

async function AuditTab({ supabase }: { supabase: AdminSupabase }) {
  const { data, error } = await supabase.rpc("transport_admin_audit_logs", { p_limit: 100 });
  const logs = ((data as { logs?: AdminAuditLogEntry[] } | null)?.logs ?? []) as AdminAuditLogEntry[];

  return (
    <section className="rounded-xl border border-border bg-white p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Transport audit log</h2>
          <p className="mt-1 text-sm text-muted">
            Most recent 100 transport administration actions, including live
            fleet views, location-history views, verifications, settings changes
            and data purges.
          </p>
        </div>
        <p className="text-sm text-muted">
          {logs.length} {logs.length === 1 ? "entry" : "entries"}
        </p>
      </div>

      {error ? (
        <div className="mt-3">
          <FormAlert tone="warning">
            The transport audit log could not be loaded. Refresh the page to try again.
          </FormAlert>
        </div>
      ) : null}

      {!error && logs.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-border bg-gray-50 p-6 text-center text-sm text-muted">
          No transport administration actions have been recorded yet.
        </p>
      ) : null}

      {logs.length > 0 ? (
        <ul className="mt-4 divide-y divide-border text-sm">
          {logs.map((log) => (
            <li key={log.id} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">
                    {AUDIT_ACTION_LABELS[log.action] ?? log.action.replace(/\./g, " ")}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {log.admin_name}
                    {log.target_id ? ` · target ${log.target_type} ${log.target_id.slice(0, 8)}` : ` · target ${log.target_type}`}
                  </p>
                </div>
                <p className="text-xs text-muted">{formatDateTime(log.created_at)}</p>
              </div>
              {log.details ? (
                <pre className="mt-2 overflow-x-auto rounded-lg bg-gray-50 px-3 py-2 text-[11px] leading-relaxed text-muted">
                  {JSON.stringify(log.details)}
                </pre>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
