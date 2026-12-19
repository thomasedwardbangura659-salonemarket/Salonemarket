import type { ReactNode } from "react";

export function FormAlert({
  tone,
  children,
}: {
  tone: "error" | "success" | "info" | "warning";
  children: ReactNode;
}) {
  const styles = {
    error: "border-red-200 bg-red-50 text-red-800",
    success: "border-green-200 bg-green-50 text-green-800",
    info: "border-border bg-gray-50 text-foreground",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
  }[tone];

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-lg border px-3 py-2.5 text-sm leading-relaxed ${styles}`}
    >
      {children}
    </div>
  );
}

export function SetupNotice({ className = "" }: { className?: string }) {
  return (
    <div
      className={`rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900 ${className}`}
    >
      <p className="font-semibold">Accounts are not available right now</p>
      <p className="mt-1">
        Signing in and accounts are temporarily unavailable. You can still
        browse products. Please try again later.
      </p>
      <p className="mt-2 text-xs text-amber-800">
        Browsing remains fully available while accounts are being set up.
      </p>
    </div>
  );
}
