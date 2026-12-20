"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  authoriseAdminAction,
  recordDeniedDbError,
} from "@/lib/admin-permissions";
import { DEFAULT_TRANSPORT_SETTINGS, type TransportSettings } from "@/lib/transport/types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABS = [
  "overview",
  "verification",
  "live",
  "trips",
  "reports",
  "settings",
  "audit",
] as const;

const DRIVER_STATUS_FILTERS = ["pending", "verified", "rejected", "suspended"];
const REPORT_STATUSES = ["open", "reviewing", "resolved", "dismissed"];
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
const REVIEW_DECISIONS = ["approve", "reject", "suspend", "reinstate", "force_offline"];
const SETTING_KEYS = Object.keys(DEFAULT_TRANSPORT_SETTINGS) as (keyof TransportSettings)[];

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function errorToken(error: { code?: string } | null): string {
  switch (error?.code) {
    case "42501":
      return "unauthorised";
    case "22023":
      return "invalid";
    case "P0002":
      return "not-found";
    case "55000":
      return "invalid-choice";
    case "42883":
    case "42P01":
    case "PGRST202":
    case "PGRST205":
      return "migration";
    default:
      return "unknown";
  }
}

function returnUrl(
  key: "notice" | "error",
  value: string,
  formData: FormData,
  extra?: { detail?: string }
): string {
  const params = new URLSearchParams();
  const tab = field(formData, "returnTab");
  if ((TABS as readonly string[]).includes(tab)) params.set("tab", tab);
  params.set(key, value);

  const status = field(formData, "returnStatus");
  if (DRIVER_STATUS_FILTERS.includes(status)) params.set("status", status);
  const query = field(formData, "returnQuery").slice(0, 80);
  if (query) params.set("q", query);
  const category = field(formData, "returnCategory");
  if (UUID_PATTERN.test(category)) params.set("category", category);
  const district = field(formData, "returnDistrict");
  if (UUID_PATTERN.test(district)) params.set("district", district);
  const reportStatus = field(formData, "returnReportStatus");
  if (REPORT_STATUSES.includes(reportStatus)) params.set("reportStatus", reportStatus);
  const tripStatus = field(formData, "returnTripStatus");
  if (TRIP_STATUSES.includes(tripStatus)) params.set("tripStatus", tripStatus);

  if (extra?.detail) {
    const detail = extra.detail.replace(/[^a-zA-Z0-9 .,'()\-]/g, "").trim().slice(0, 160);
    if (detail) params.set("detail", detail);
  }

  return `/transport/admin?${params.toString()}`;
}

function failure(formData: FormData, error: { code?: string; message?: string } | null): never {
  const token = errorToken(error);
  const detail =
    token === "invalid" && error?.message && error.message.length <= 200
      ? error.message
      : undefined;
  redirect(returnUrl("error", token, formData, { detail }));
}

export async function reviewDriverAction(formData: FormData): Promise<void> {
  const driverId = field(formData, "driverId");
  const decision = field(formData, "decision");
  const note = field(formData, "note").slice(0, 400);

  const auth = await authoriseAdminAction(
    "transport_verification",
    "transport",
    "transport_admin_review_driver",
    UUID_PATTERN.test(driverId) ? driverId : null
  );
  if (!auth.ok) redirect(returnUrl("error", "unauthorised", formData));
  const { supabase } = auth;

  if (!UUID_PATTERN.test(driverId) || !REVIEW_DECISIONS.includes(decision)) {
    redirect(returnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("transport_admin_review_driver", {
    p_driver_id: driverId,
    p_decision: decision,
    p_note: note || null,
  });
  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "transport",
      "transport_admin_review_driver",
      driverId
    );
    failure(formData, error);
  }

  revalidatePath("/transport/admin");
  revalidatePath("/admin/audit");
  const notice =
    decision === "approve"
      ? "driver-approved"
      : decision === "reject"
        ? "driver-rejected"
        : decision === "suspend"
          ? "driver-suspended"
          : decision === "reinstate"
            ? "driver-reinstated"
            : "driver-offline";
  redirect(returnUrl("notice", notice, formData));
}

export async function resolveReportAction(formData: FormData): Promise<void> {
  const reportId = field(formData, "reportId");
  const status = field(formData, "status");
  const note = field(formData, "note").slice(0, 1000);

  const auth = await authoriseAdminAction(
    "transport_verification",
    "transport",
    "transport_admin_resolve_report",
    UUID_PATTERN.test(reportId) ? reportId : null
  );
  if (!auth.ok) redirect(returnUrl("error", "unauthorised", formData));
  const { supabase } = auth;

  if (!UUID_PATTERN.test(reportId) || !REPORT_STATUSES.includes(status)) {
    redirect(returnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("transport_admin_resolve_report", {
    p_report_id: reportId,
    p_status: status,
    p_note: note || null,
  });
  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "transport",
      "transport_admin_resolve_report",
      reportId
    );
    failure(formData, error);
  }

  revalidatePath("/transport/admin");
  revalidatePath("/admin/audit");
  redirect(returnUrl("notice", "report-updated", formData));
}

export async function setCategoryActiveAction(formData: FormData): Promise<void> {
  const categoryId = field(formData, "categoryId");
  const activeRaw = field(formData, "active");

  const auth = await authoriseAdminAction(
    "transport_verification",
    "transport",
    "transport_admin_set_category_active",
    UUID_PATTERN.test(categoryId) ? categoryId : null
  );
  if (!auth.ok) redirect(returnUrl("error", "unauthorised", formData));
  const { supabase } = auth;

  if (!UUID_PATTERN.test(categoryId) || (activeRaw !== "true" && activeRaw !== "false")) {
    redirect(returnUrl("error", "invalid", formData));
  }

  const { error } = await supabase.rpc("transport_admin_set_category_active", {
    p_category_id: categoryId,
    p_is_active: activeRaw === "true",
  });
  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "transport",
      "transport_admin_set_category_active",
      categoryId
    );
    failure(formData, error);
  }

  revalidatePath("/transport/admin");
  revalidatePath("/transport");
  revalidatePath("/admin/audit");
  redirect(returnUrl("notice", "category-updated", formData));
}

export async function updateSettingsAction(formData: FormData): Promise<void> {
  const auth = await authoriseAdminAction(
    "transport_verification",
    "transport",
    "transport_admin_update_settings"
  );
  if (!auth.ok) redirect(returnUrl("error", "unauthorised", formData));
  const { supabase } = auth;
  const payload: Record<string, number> = {};

  for (const key of SETTING_KEYS) {
    const raw = field(formData, key);
    if (!/^\d{1,7}$/.test(raw)) {
      redirect(
        returnUrl("error", "invalid", formData, {
          detail: `Setting ${key.replace(/_/g, " ")} must be a whole number.`,
        })
      );
    }
    payload[key] = Number(raw);
  }

  const { error } = await supabase.rpc("transport_admin_update_settings", {
    p_settings: payload,
  });
  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "transport",
      "transport_admin_update_settings",
      null
    );
    failure(formData, error);
  }

  revalidatePath("/transport/admin");
  revalidatePath("/transport");
  revalidatePath("/admin/audit");
  redirect(returnUrl("notice", "settings-updated", formData));
}

export async function purgeExpiredDataAction(formData: FormData): Promise<void> {
  const auth = await authoriseAdminAction(
    "transport_verification",
    "transport",
    "transport_admin_purge_expired_data"
  );
  if (!auth.ok) redirect(returnUrl("error", "unauthorised", formData));
  const { supabase } = auth;
  const { error } = await supabase.rpc("transport_admin_purge_expired_data");
  if (error) {
    await recordDeniedDbError(
      supabase,
      error,
      "transport",
      "transport_admin_purge_expired_data",
      null
    );
    failure(formData, error);
  }

  revalidatePath("/transport/admin");
  revalidatePath("/admin/audit");
  redirect(returnUrl("notice", "purged", formData));
}
