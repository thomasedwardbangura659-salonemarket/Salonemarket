import {
  isMissingColumnError,
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";

export type RpcErrorLike =
  | { code?: string; message?: string; details?: string | null; hint?: string | null }
  | null
  | undefined;

const MIGRATION_HINT =
  "Transport needs the latest CITYMarket database migration (supabase/migrations/20261219120000_transport.sql).";

export function isTransportMigrationMissing(error: RpcErrorLike): boolean {
  if (!error) return false;
  return (
    isMissingRelationError(error.code) ||
    isMissingColumnError(error.code) ||
    isMissingFunctionError(error.code)
  );
}

export function transportErrorMessage(error: RpcErrorLike, fallback: string): string {
  if (!error) return fallback;
  if (isTransportMigrationMissing(error)) return MIGRATION_HINT;
  const raw = (error.message ?? "").trim();
  if (
    raw &&
    raw.length <= 260 &&
    ["42501", "22023", "23505", "23514", "55000", "54000", "P0002", "PGRST301", "PGRST116"].includes(
      error.code ?? ""
    )
  ) {
    return raw;
  }
  return fallback;
}

export function transportErrorStatus(error: RpcErrorLike): number {
  if (!error) return 500;
  if (isTransportMigrationMissing(error)) return 503;
  switch (error.code) {
    case "42501":
    case "PGRST301":
      return 403;
    case "22023":
    case "23514":
      return 400;
    case "23505":
    case "55000":
      return 409;
    case "54000":
      return 429;
    case "P0002":
    case "PGRST116":
      return 404;
    default:
      return 500;
  }
}
