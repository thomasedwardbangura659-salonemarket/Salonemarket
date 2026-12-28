import type { Metadata } from "next";
import { FormAlert } from "@/components/account/FormAlert";
import { requireFounderAccess } from "@/lib/admin-permissions";

export const metadata: Metadata = {
  title: "Storage usage — Founder Admin",
  description: "Monitor CITYMarket database and file storage usage.",
  robots: { index: false, follow: false },
};

type Usage = {
  database_bytes: number;
  database_limit_bytes: number;
  storage_bytes: number;
  storage_limit_bytes: number;
  storage_objects: number;
  database_percent: number;
  storage_percent: number;
  alert_level: "normal" | "warning" | "high" | "critical";
};

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "Unavailable";
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(2)} ${units[unit]}`;
}

function UsageMeter({
  label,
  used,
  limit,
  percent,
}: {
  label: string;
  used: number;
  limit: number;
  percent: number;
}) {
  const safePercent = Math.max(0, Math.min(100, percent));
  const tone =
    percent >= 90
      ? "bg-red-600"
      : percent >= 80
        ? "bg-orange-500"
        : percent >= 70
          ? "bg-amber-500"
          : "bg-primary";

  return (
    <section className="rounded-xl border border-border bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{label}</h2>
          <p className="mt-1 text-sm text-muted">
            {formatBytes(used)} used of {formatBytes(limit)}
          </p>
        </div>
        <p className="text-xl font-bold tabular-nums">{percent.toFixed(2)}%</p>
      </div>
      <div
        className="mt-4 h-3 overflow-hidden rounded-full bg-gray-100"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, percent)}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${safePercent}%` }} />
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted">
        <span>70% warning</span>
        <span>80% high</span>
        <span>90% critical</span>
      </div>
    </section>
  );
}

export default async function StorageUsagePage() {
  const { supabase } = await requireFounderAccess();
  const { data, error } = await supabase.rpc("admin_storage_usage");
  const row = (Array.isArray(data) ? data[0] : data) as Usage | null;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold">Storage usage</h2>
        <p className="mt-1 text-sm text-muted">
          Live usage against the Supabase Free plan reference allowances. This page
          is private to the marketplace founder.
        </p>
      </div>

      {error || !row ? (
        <FormAlert tone="warning">
          Storage usage could not be loaded. Check that the founder storage
          monitoring migration is installed and your founder session is active.
        </FormAlert>
      ) : (
        <>
          {row.alert_level === "critical" ? (
            <FormAlert tone="error">
              Critical storage warning: at least one resource has reached 90% of
              its current Free plan reference allowance. Review usage and arrange
              cleanup or an upgrade before accepting more uploads.
            </FormAlert>
          ) : row.alert_level === "high" ? (
            <FormAlert tone="warning">
              High storage warning: at least one resource has reached 80%.
              Prepare a cleanup and capacity plan.
            </FormAlert>
          ) : row.alert_level === "warning" ? (
            <FormAlert tone="warning">
              Storage warning: at least one resource has reached 70%. Keep an eye
              on new uploads and generated files.
            </FormAlert>
          ) : (
            <FormAlert tone="success">
              Storage is below the 70% warning threshold.
            </FormAlert>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <UsageMeter
              label="Database"
              used={Number(row.database_bytes)}
              limit={Number(row.database_limit_bytes)}
              percent={Number(row.database_percent)}
            />
            <UsageMeter
              label="File storage"
              used={Number(row.storage_bytes)}
              limit={Number(row.storage_limit_bytes)}
              percent={Number(row.storage_percent)}
            />
          </div>

          <section className="rounded-xl border border-border bg-white p-5">
            <h2 className="font-semibold">Stored files</h2>
            <p className="mt-1 text-2xl font-bold tabular-nums">
              {Number(row.storage_objects).toLocaleString()}
            </p>
            <p className="text-sm text-muted">
              Current object count across Supabase Storage buckets.
            </p>
          </section>
        </>
      )}

      <p className="text-xs text-muted">
        These figures use the Free plan reference limits of 500 MB database and
        1 GB file storage. Supabase can change plan allowances; verify the
        project’s current quota in its Usage dashboard. This page reports usage
        when opened or refreshed; it does not yet send email or push alerts.
      </p>
    </div>
  );
}
