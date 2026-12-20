import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "./auth";
import {
  isMissingFunctionError,
  isMissingRelationError,
} from "./db-errors";

export const ADMIN_PERMISSIONS = [
  "dashboard_statistics",
  "buyer_account_management",
  "seller_account_management",
  "seller_verification",
  "product_moderation",
  "advertisement_moderation",
  "category_management",
  "location_management",
  "order_management",
  "reports_complaints",
  "transport_verification",
  "audit_records",
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

const PERMISSION_SET = new Set<string>(ADMIN_PERMISSIONS);

export function isAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === "string" && PERMISSION_SET.has(value);
}

export const ADMIN_MODULE_LABELS: Record<AdminPermission, string> = {
  dashboard_statistics: "Dashboard statistics",
  buyer_account_management: "Buyer account management",
  seller_account_management: "Seller account management",
  seller_verification: "Seller verification",
  product_moderation: "Product moderation",
  advertisement_moderation: "Advertisement moderation",
  category_management: "Category management",
  location_management: "District and locality management",
  order_management: "Order management",
  reports_complaints: "Reports and complaints",
  transport_verification: "Transport verification",
  audit_records: "Administrative audit records",
};

function founderRpcUnavailable(error: { code?: string } | null): boolean {
  const code = error?.code;
  return (
    isMissingFunctionError(code) ||
    isMissingRelationError(code) ||
    code === "PGRST202" ||
    code === "42883" ||
    code === "42P01"
  );
}

export type AdminAccess = {
  supabase: Awaited<ReturnType<typeof getSessionUser>>["supabase"];
  user: Awaited<ReturnType<typeof getSessionUser>>["user"];
  isFounder: boolean;
  available: boolean;
  permissions: AdminPermission[];
  has: (permission: AdminPermission) => boolean;
  hasAny: (permissions: AdminPermission[]) => boolean;
};

export const getAdminAccess = cache(async (): Promise<AdminAccess> => {
  const { supabase, user } = await getSessionUser();
  const empty = (available: boolean): AdminAccess => ({
    supabase,
    user,
    isFounder: false,
    available,
    permissions: [],
    has: () => false,
    hasAny: () => false,
  });

  if (!supabase || !user) return empty(Boolean(supabase));

  const [permissionsResult, founderResult] = await Promise.all([
    supabase.rpc("current_admin_permissions"),
    supabase.rpc("is_founder"),
  ]);

  const isFounder = !founderResult.error && founderResult.data === true;

  let permissions: AdminPermission[] = [];
  let available = true;

  if (permissionsResult.error) {
    if (founderRpcUnavailable(permissionsResult.error)) {
      // Older database without the permission catalog: fall back to the
      // original founder-only behaviour instead of locking the founder out.
      available = !founderRpcUnavailable(founderResult.error);
      permissions = isFounder ? [...ADMIN_PERMISSIONS] : [];
    } else {
      available = false;
    }
  } else {
    const raw = Array.isArray(permissionsResult.data)
      ? permissionsResult.data
      : [];
    permissions = raw.filter(isAdminPermission);
  }

  const permissionSet = new Set<AdminPermission>(permissions);

  return {
    supabase,
    user,
    isFounder,
    available,
    permissions,
    has: (permission) => isFounder || permissionSet.has(permission),
    hasAny: (list) =>
      isFounder || list.some((permission) => permissionSet.has(permission)),
  };
});

export async function requireAdminAccess(): Promise<
  AdminAccess & { supabase: NonNullable<AdminAccess["supabase"]>; user: NonNullable<AdminAccess["user"]> }
> {
  const access = await getAdminAccess();

  if (!access.supabase || !access.available) notFound();
  if (!access.user) redirect("/login?next=/admin");
  if (!access.isFounder && access.permissions.length === 0) notFound();

  return access as AdminAccess & {
    supabase: NonNullable<AdminAccess["supabase"]>;
    user: NonNullable<AdminAccess["user"]>;
  };
}

export async function requireAdminPermission(
  permission: AdminPermission
): Promise<
  AdminAccess & { supabase: NonNullable<AdminAccess["supabase"]>; user: NonNullable<AdminAccess["user"]> }
> {
  const access = await requireAdminAccess();
  if (!access.has(permission)) notFound();
  return access;
}

export async function requireAdminAny(
  permissions: AdminPermission[]
): Promise<
  AdminAccess & { supabase: NonNullable<AdminAccess["supabase"]>; user: NonNullable<AdminAccess["user"]> }
> {
  const access = await requireAdminAccess();
  if (!access.hasAny(permissions)) notFound();
  return access;
}

export async function requireFounderAccess(): Promise<
  AdminAccess & { supabase: NonNullable<AdminAccess["supabase"]>; user: NonNullable<AdminAccess["user"]> }
> {
  const access = await requireAdminAccess();
  if (!access.isFounder) notFound();
  return access;
}

export async function recordDeniedAttempt(
  supabase: NonNullable<AdminAccess["supabase"]> | null,
  module: string,
  action: string | null,
  targetId: string | null
): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.rpc("admin_record_denied_attempt", {
      p_module: module,
      p_action: action,
      p_target_id: targetId,
    });
  } catch {
    // Recording a denied attempt must never break the caller's response.
  }
}

export async function recordDeniedDbError(
  supabase: NonNullable<AdminAccess["supabase"]> | null,
  error: { code?: string } | null,
  module: string,
  action: string,
  targetId: string | null
): Promise<void> {
  if (!error) return;
  if (error.code !== "42501" && error.code !== "PGRST301") return;
  await recordDeniedAttempt(supabase, module, action, targetId);
}

export type AdminActionAuthorisation =
  | {
      ok: true;
      supabase: NonNullable<AdminAccess["supabase"]>;
      user: NonNullable<AdminAccess["user"]>;
      access: AdminAccess;
    }
  | { ok: false; message: string };

export async function authoriseAdminAction(
  permissions: AdminPermission[] | AdminPermission,
  module: string,
  action: string,
  targetId?: string | null
): Promise<AdminActionAuthorisation> {
  const required = Array.isArray(permissions) ? permissions : [permissions];
  const access = await getAdminAccess();

  if (!access.supabase || !access.available) {
    return { ok: false, message: "Administration is not available right now." };
  }
  if (!access.user) {
    return {
      ok: false,
      message: "Your session has expired. Please sign in again.",
    };
  }
  if (!access.hasAny(required)) {
    await recordDeniedAttempt(
      access.supabase,
      module,
      action,
      targetId ?? null
    );
    return {
      ok: false,
      message: "You do not have permission to perform this action.",
    };
  }

  return {
    ok: true,
    supabase: access.supabase as NonNullable<AdminAccess["supabase"]>,
    user: access.user as NonNullable<AdminAccess["user"]>,
    access,
  };
}

export async function authoriseFounderAction(
  module: string,
  action: string,
  targetId?: string | null
): Promise<AdminActionAuthorisation> {
  const access = await getAdminAccess();

  if (!access.supabase || !access.available) {
    return { ok: false, message: "Administration is not available right now." };
  }
  if (!access.user) {
    return {
      ok: false,
      message: "Your session has expired. Please sign in again.",
    };
  }
  if (!access.isFounder) {
    await recordDeniedAttempt(
      access.supabase,
      module,
      action,
      targetId ?? null
    );
    return {
      ok: false,
      message: "Only the marketplace founder can manage staff accounts.",
    };
  }

  return {
    ok: true,
    supabase: access.supabase as NonNullable<AdminAccess["supabase"]>,
    user: access.user as NonNullable<AdminAccess["user"]>,
    access,
  };
}
