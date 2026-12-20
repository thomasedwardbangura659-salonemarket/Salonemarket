import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import RoleBadge from "@/components/admin/RoleBadge";
import { formatAccountDate } from "@/lib/account-types";
import {
  ADMIN_MODULE_LABELS,
  ADMIN_PERMISSIONS,
  isAdminPermission,
  requireFounderAccess,
} from "@/lib/admin-permissions";
import { isMissingFunctionError, sanitizeSearchTerm } from "@/lib/db-errors";
import {
  grantStaffPermissionAction,
  grantStaffRoleAction,
  revokeStaffPermissionAction,
  revokeStaffRoleAction,
  setStaffSuspendedAction,
} from "../actions";

export const metadata: Metadata = {
  title: "Staff & permissions — Founder Admin",
  description: "Manage CTMarket staff roles, individual permissions and access.",
};

const ASSIGNABLE_ROLES = [
  { value: "admin", label: "Admin" },
  { value: "staff", label: "Staff" },
  { value: "support", label: "Support" },
];

const SUCCESS_MESSAGES: Record<string, string> = {
  granted: "Staff role granted.",
  revoked: "Staff role revoked. Any permissions for that account were cleared.",
  permissionGranted: "Permission granted.",
  permissionRevoked: "Permission revoked. The change takes effect immediately.",
  staffSuspended: "Staff account suspended. Its permissions are inactive.",
  staffRestored: "Staff account restored.",
};

const ERROR_MESSAGES: Record<string, string> = {
  unauthorised: "Only the marketplace founder can manage staff accounts.",
  invalid: "That request was invalid. Refresh the page and try again.",
  "not-found": "That account or role could not be found.",
  "invalid-choice": "That change is not allowed for this account.",
  migration:
    "Staff permission management needs the latest database migration. Apply supabase/migrations/20261222120100_founder_supremacy_and_security.sql first.",
  unknown: "The change could not be saved. Please try again.",
};

type DetailedStaffRow = {
  staff_user_id: string;
  staff_email: string;
  staff_full_name: string;
  staff_roles: string[];
  staff_permissions: string[];
  is_suspended: boolean;
  first_granted_at: string;
};

type LegacyStaffRow = {
  staff_user_id: string;
  staff_email: string;
  staff_full_name: string;
  staff_roles: string[];
  first_granted_at: string;
};

type PermissionOption = {
  code: string;
  label: string;
  description: string;
};

type AccountRow = {
  id: string;
  full_name: string;
  email: string;
};

type ActivityRow = {
  id: number;
  actor_id: string | null;
  actor_name: string;
  action: string;
  target_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanTerm(value: string | string[] | undefined): string {
  return sanitizeSearchTerm(firstParam(value), 80);
}

function permissionLabel(code: string): string {
  if (isAdminPermission(code)) return ADMIN_MODULE_LABELS[code];
  return code;
}

function activitySummary(details: Record<string, unknown> | null): string {
  const result = typeof details?.result === "string" ? details.result : "";
  const bits: string[] = [];
  if (typeof details?.role === "string") bits.push(`Role: ${details.role}`);
  if (typeof details?.permission === "string") {
    bits.push(`Permission: ${permissionLabel(details.permission)}`);
  }
  if (typeof details?.reason === "string" && details.reason.trim()) {
    bits.push(`Reason: ${details.reason}`);
  }
  if (typeof details?.summary === "string" && details.summary.trim()) {
    bits.push(details.summary);
  }
  if (result === "denied") bits.push("Rejected");
  return bits.join(" · ");
}

export default async function AdminStaffPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireFounderAccess();

  const term = cleanTerm(params.q);
  const errorParam = firstParam(params.error);
  const successKey = Object.keys(SUCCESS_MESSAGES).find(
    (key) => firstParam(params[key]) === "1"
  );

  const detailedResult = await supabase.rpc("admin_list_staff_detailed");
  const detailedAvailable =
    !detailedResult.error ||
    !isMissingFunctionError(detailedResult.error.code);

  let staff: DetailedStaffRow[] = [];
  let staffError = false;

  if (detailedAvailable) {
    if (detailedResult.error) {
      staffError = true;
    } else {
      staff = ((detailedResult.data ?? []) as DetailedStaffRow[]).map((row) => ({
        ...row,
        staff_roles: row.staff_roles ?? [],
        staff_permissions: row.staff_permissions ?? [],
      }));
    }
  } else {
    const legacy = await supabase.rpc("admin_list_staff");
    if (legacy.error) {
      staffError = true;
    } else {
      staff = ((legacy.data ?? []) as LegacyStaffRow[]).map((row) => ({
        ...row,
        staff_roles: row.staff_roles ?? [],
        staff_permissions: [],
        is_suspended: false,
      }));
    }
  }

  let permissionOptions: PermissionOption[] = ADMIN_PERMISSIONS.map((code) => ({
    code,
    label: ADMIN_MODULE_LABELS[code],
    description: "",
  }));
  if (detailedAvailable) {
    const { data: catalog, error: catalogError } = await supabase
      .from("admin_permissions")
      .select("code, label, description")
      .order("sort_order", { ascending: true });
    if (!catalogError && Array.isArray(catalog) && catalog.length > 0) {
      permissionOptions = catalog as PermissionOption[];
    }
  }

  const activityResult = detailedAvailable
    ? await supabase.rpc("admin_staff_activity", {
        p_user_id: null,
        p_limit: 50,
      })
    : { data: [] as ActivityRow[], error: null };
  const activity = (activityResult.data ?? []) as ActivityRow[];

  const staffIds = new Set(staff.map((member) => member.staff_user_id));

  let accountsQuery = supabase
    .from("profiles")
    .select("id, full_name, email")
    .order("created_at", { ascending: false })
    .limit(term ? 25 : 50);

  if (term) {
    accountsQuery = accountsQuery.or(
      `full_name.ilike.%${term}%,email.ilike.%${term}%`
    );
  }

  const { data: accountsData, error: accountsError } = await accountsQuery;
  const accounts = (accountsData ?? []) as AccountRow[];

  const lowerTerm = term.toLowerCase();
  const visibleStaff = lowerTerm
    ? staff.filter(
        (member) =>
          member.staff_email.toLowerCase().includes(lowerTerm) ||
          member.staff_full_name.toLowerCase().includes(lowerTerm)
      )
    : staff;

  return (
    <div className="space-y-4">
      {successKey ? (
        <FormAlert tone="success">{SUCCESS_MESSAGES[successKey]}</FormAlert>
      ) : null}
      {ERROR_MESSAGES[errorParam] ? (
        <FormAlert tone="error">{ERROR_MESSAGES[errorParam]}</FormAlert>
      ) : null}
      {staffError || accountsError ? (
        <FormAlert tone="warning">
          Staff data could not be loaded. Refresh the page to try again.
        </FormAlert>
      ) : null}
      {!detailedAvailable ? (
        <FormAlert tone="warning">
          Individual staff permissions are not available yet. Apply{" "}
          <code className="font-mono text-xs">
            supabase/migrations/20261222120100_founder_supremacy_and_security.sql
          </code>{" "}
          to enable per-permission access control.
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-primary/20 bg-primary-light/50 p-5">
        <h2 className="text-base font-semibold">Founder access is protected</h2>
        <p className="mt-1 text-sm leading-relaxed text-foreground">
          The founder role can only be granted by a database owner with a
          one-time SQL statement. It is never granted, modified or revoked from
          this dashboard. Only the founder can appoint or remove staff, grant or
          revoke individual permissions, or suspend staff. Permissions take
          effect immediately, including for accounts that are already signed in.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Staff members</h2>
            <p className="mt-1 text-sm text-muted">
              Everyone with a staff role, including the database-managed
              founder, with the permissions granted to each account.
            </p>
          </div>
          <p className="text-sm text-muted">
            {visibleStaff.length}{" "}
            {visibleStaff.length === 1 ? "member" : "members"}
          </p>
        </div>

        <form method="get" className="mt-4 flex flex-wrap gap-2">
          <input
            type="search"
            name="q"
            defaultValue={term}
            placeholder="Search staff by name or email"
            aria-label="Search staff"
            className="min-w-0 flex-1 rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          />
          <button
            type="submit"
            className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            Search
          </button>
          {term ? (
            <Link
              href="/admin/staff"
              className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          ) : null}
        </form>

        {visibleStaff.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-border bg-gray-50 p-6 text-center text-sm text-muted">
            {term
              ? "No staff members match this search."
              : "No staff roles have been granted yet."}
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {visibleStaff.map((member) => {
              const isFounderAccount = member.staff_roles.includes("founder");
              const assigned = new Set(member.staff_permissions);
              const grantable = permissionOptions.filter(
                (option) => !assigned.has(option.code)
              );
              return (
                <li
                  key={member.staff_user_id}
                  className="rounded-lg border border-border bg-gray-50/60 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {member.staff_full_name || "Unnamed account"}
                      </p>
                      <p className="break-all text-xs text-muted">
                        {member.staff_email || member.staff_user_id}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        First granted{" "}
                        {formatAccountDate(member.first_granted_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {member.staff_roles.map((role) =>
                        role === "founder" || isFounderAccount ? (
                          <span
                            key={role}
                            className="inline-flex items-center gap-2"
                          >
                            <RoleBadge role={role} />
                          </span>
                        ) : (
                          <form
                            key={role}
                            action={revokeStaffRoleAction}
                            className="inline-flex items-center gap-1"
                          >
                            <input
                              type="hidden"
                              name="userId"
                              value={member.staff_user_id}
                            />
                            <input type="hidden" name="role" value={role} />
                            <RoleBadge role={role} />
                            <button
                              type="submit"
                              className="rounded-md px-2 py-1 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
                            >
                              Revoke
                            </button>
                          </form>
                        )
                      )}
                      {isFounderAccount ? (
                        <span className="text-xs text-muted">
                          Database-managed
                        </span>
                      ) : null}
                      {member.is_suspended ? (
                        <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                          Suspended
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {isFounderAccount ? (
                    <p className="mt-3 rounded-md border border-primary/20 bg-white px-3 py-2 text-xs text-muted">
                      Founder access is protected and cannot be edited here.
                    </p>
                  ) : (
                    <>
                      <div className="mt-3 border-t border-border pt-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                          Individual permissions
                        </p>
                        {member.staff_permissions.length === 0 ? (
                          <p className="mt-1.5 text-xs text-muted">
                            No permissions assigned yet. This account cannot open
                            any staff module.
                          </p>
                        ) : (
                          <ul className="mt-2 flex flex-wrap gap-2">
                            {member.staff_permissions.map((permission) => (
                              <li key={permission}>
                                <form
                                  action={revokeStaffPermissionAction}
                                  className="inline-flex items-center gap-1 rounded-full border border-border bg-white py-0.5 pl-2.5 pr-1"
                                >
                                  <input
                                    type="hidden"
                                    name="userId"
                                    value={member.staff_user_id}
                                  />
                                  <input
                                    type="hidden"
                                    name="permission"
                                    value={permission}
                                  />
                                  <span className="text-xs font-medium">
                                    {permissionLabel(permission)}
                                  </span>
                                  <button
                                    type="submit"
                                    aria-label={`Revoke ${permissionLabel(permission)}`}
                                    className="rounded-full px-1.5 py-0.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
                                  >
                                    ×
                                  </button>
                                </form>
                              </li>
                            ))}
                          </ul>
                        )}

                        {grantable.length > 0 ? (
                          <form
                            action={grantStaffPermissionAction}
                            className="mt-3 flex flex-wrap items-center gap-2"
                          >
                            <input
                              type="hidden"
                              name="userId"
                              value={member.staff_user_id}
                            />
                            <select
                              name="permission"
                              aria-label={`Permission to grant to ${member.staff_full_name || member.staff_email}`}
                              defaultValue={grantable[0].code}
                              className="min-w-0 flex-1 rounded-lg border border-border bg-white px-2.5 py-2 text-sm outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
                            >
                              {grantable.map((option) => (
                                <option key={option.code} value={option.code}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="submit"
                              className="rounded-lg border border-primary bg-white px-3 py-2 text-xs font-semibold text-primary-text transition-colors hover:bg-primary-light"
                            >
                              Grant permission
                            </button>
                          </form>
                        ) : null}
                      </div>

                      <details className="mt-3 border-t border-border pt-3">
                        <summary className="cursor-pointer text-xs font-semibold text-primary-text">
                          {member.is_suspended
                            ? "Reinstate staff account"
                            : "Suspend staff account"}
                        </summary>
                        <form
                          action={setStaffSuspendedAction}
                          className="mt-2 flex flex-wrap items-end gap-2"
                        >
                          <input
                            type="hidden"
                            name="userId"
                            value={member.staff_user_id}
                          />
                          <input
                            type="hidden"
                            name="suspended"
                            value={member.is_suspended ? "false" : "true"}
                          />
                          <label className="min-w-0 flex-1 text-xs font-medium text-muted">
                            {member.is_suspended
                              ? "Reason for restoring (optional)"
                              : "Reason for suspension (required)"}
                            <input
                              name="reason"
                              required={!member.is_suspended}
                              minLength={member.is_suspended ? undefined : 3}
                              maxLength={500}
                              placeholder={
                                member.is_suspended
                                  ? "Access restored"
                                  : "Why is this staff account being suspended?"
                              }
                              className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
                            />
                          </label>
                          <button
                            type="submit"
                            className={
                              member.is_suspended
                                ? "rounded-lg border border-primary bg-primary px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary-hover"
                                : "rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100"
                            }
                          >
                            {member.is_suspended ? "Restore access" : "Suspend"}
                          </button>
                        </form>
                      </details>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <div>
          <h2 className="text-base font-semibold">Grant a role</h2>
          <p className="mt-1 text-sm text-muted">
            Choose an existing account. Accounts are never created here, and the
            founder role cannot be granted. Granting a role does not grant any
            permissions automatically — assign each permission explicitly above.
          </p>
        </div>

        {accounts.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-border bg-gray-50 p-6 text-center text-sm text-muted">
            {term
              ? "No accounts match this search."
              : "No accounts are available to grant roles to."}
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-border">
            {accounts.map((account) => (
              <li
                key={account.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{account.full_name}</p>
                  <p className="truncate text-xs text-muted">
                    {account.email}
                  </p>
                  {staffIds.has(account.id) ? (
                    <p className="text-xs font-medium text-primary-text">
                      Already has a staff role
                    </p>
                  ) : null}
                </div>
                <form
                  action={grantStaffRoleAction}
                  className="flex items-center gap-2"
                >
                  <input type="hidden" name="userId" value={account.id} />
                  <select
                    name="role"
                    aria-label={`Role for ${account.full_name}`}
                    defaultValue="support"
                    className="rounded-lg border border-border bg-gray-50 px-2.5 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
                  >
                    {ASSIGNABLE_ROLES.map((role) => (
                      <option key={role.value} value={role.value}>
                        {role.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="rounded-lg border border-primary bg-white px-3 py-2 text-sm font-semibold text-primary-text transition-colors hover:bg-primary-light"
                  >
                    Grant
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-3 text-xs text-muted">
          {term
            ? `Showing accounts matching “${term}”.`
            : "Showing the 50 newest accounts. Use search to find any account by name or email."}
        </p>
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <h2 className="text-base font-semibold">
          Staff and permission change history
        </h2>
        <p className="mt-1 text-sm text-muted">
          Recent role, permission and staff access changes, including rejected
          sensitive attempts. Every entry is append-only.
        </p>
        {activity.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-border bg-gray-50 p-4 text-sm text-muted">
            No staff history has been recorded yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-border text-sm">
            {activity.map((item) => {
              const summary = activitySummary(item.details);
              return (
                <li key={item.id} className="py-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {item.actor_name || "System"} ·{" "}
                        <span className="font-mono text-xs">{item.action}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        Target: {item.target_id ?? "n/a"}
                        {summary ? ` · ${summary}` : ""}
                      </p>
                    </div>
                    <p className="text-xs text-muted">
                      {formatAccountDate(item.created_at)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <Link
          href="/admin/audit"
          className="mt-4 inline-flex min-h-10 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          Open full audit log →
        </Link>
      </section>
    </div>
  );
}
