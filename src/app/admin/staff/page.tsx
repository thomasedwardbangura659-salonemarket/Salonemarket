import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import RoleBadge from "@/components/admin/RoleBadge";
import { formatAccountDate } from "@/lib/account-types";
import { sanitizeSearchTerm } from "@/lib/db-errors";
import { requireFounder } from "@/lib/founder";
import { grantStaffRoleAction, revokeStaffRoleAction } from "../actions";

export const metadata: Metadata = {
  title: "Staff roles — Founder Admin",
  description: "Manage CTMarket staff roles.",
};

const ASSIGNABLE_ROLES = [
  { value: "admin", label: "Admin" },
  { value: "staff", label: "Staff" },
  { value: "support", label: "Support" },
];

const ERROR_MESSAGES: Record<string, string> = {
  unauthorised: "You do not have founder permission for that action.",
  invalid: "That request was invalid. Refresh the page and try again.",
  "not-found": "That account or role could not be found.",
  unknown: "The change could not be saved. Please try again.",
};

type StaffRow = {
  staff_user_id: string;
  staff_email: string;
  staff_full_name: string;
  staff_roles: string[];
  first_granted_at: string;
};

type AccountRow = {
  id: string;
  full_name: string;
  email: string;
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanTerm(value: string | string[] | undefined): string {
  return sanitizeSearchTerm(firstParam(value));
}

export default async function AdminStaffPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireFounder();

  const term = cleanTerm(params.q);
  const granted = firstParam(params.granted);
  const revoked = firstParam(params.revoked);
  const errorParam = firstParam(params.error);

  const { data: staffData, error: staffError } =
    await supabase.rpc("admin_list_staff");

  const staff = (staffData ?? []) as StaffRow[];
  const staffIds = new Set(staff.map((member) => member.staff_user_id));

  let accountsQuery = supabase
    .from("profiles")
    .select("id, full_name, email")
    .order("created_at", { ascending: false })
    .limit(100);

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
      {granted === "1" ? (
        <FormAlert tone="success">
          Staff role granted. The account can now be recognised for future staff
          features.
        </FormAlert>
      ) : null}
      {revoked === "1" ? (
        <FormAlert tone="success">Staff role revoked.</FormAlert>
      ) : null}
      {ERROR_MESSAGES[errorParam] ? (
        <FormAlert tone="error">{ERROR_MESSAGES[errorParam]}</FormAlert>
      ) : null}
      {staffError || accountsError ? (
        <FormAlert tone="warning">
          Staff data could not be loaded. Refresh the page to try again.
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-primary/20 bg-primary-light/50 p-5">
        <h2 className="text-base font-semibold">Founder access is protected</h2>
        <p className="mt-1 text-sm leading-relaxed text-foreground">
          The founder role can only be granted by a database owner with a
          one-time SQL statement. It is never granted by this dashboard and
          cannot be revoked here. Admin, staff and support roles are recorded
          for future staff features; only a founder can open this console today.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Staff members</h2>
            <p className="mt-1 text-sm text-muted">
              Everyone with a staff role, including the database-managed
              founder.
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
          <ul className="mt-4 divide-y divide-border">
            {visibleStaff.map((member) => (
              <li
                key={member.staff_user_id}
                className="flex flex-wrap items-start justify-between gap-4 py-4"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {member.staff_full_name || "Unnamed account"}
                  </p>
                  <p className="break-all text-xs text-muted">
                    {member.staff_email || member.staff_user_id}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    First granted {formatAccountDate(member.first_granted_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {member.staff_roles.map((role) =>
                    role === "founder" ? (
                      <span key={role} className="inline-flex items-center gap-2">
                        <RoleBadge role={role} />
                        <span className="text-xs text-muted">
                          Database-managed
                        </span>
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
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-border bg-white p-5">
        <div>
          <h2 className="text-base font-semibold">Grant a role</h2>
          <p className="mt-1 text-sm text-muted">
            Choose an existing account. Accounts are never created here, and the
            founder role cannot be granted.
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
          Showing up to 100 accounts. Use search to find someone specific.
        </p>
      </section>
    </div>
  );
}
