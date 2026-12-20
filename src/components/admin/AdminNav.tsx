"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type AdminNavTab = {
  href: string;
  label: string;
};

export default function AdminNav({ tabs }: { tabs: AdminNavTab[] }) {
  const pathname = usePathname();

  if (tabs.length === 0) return null;

  return (
    <nav
      aria-label="Admin sections"
      className="mt-6 flex gap-1 overflow-x-auto rounded-xl border border-border bg-white p-1"
    >
      {tabs.map((tab) => {
        const active =
          tab.href === "/admin"
            ? pathname === "/admin"
            : pathname.startsWith(tab.href);

        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              active
                ? "bg-primary-light text-primary-text"
                : "text-muted hover:bg-gray-50 hover:text-foreground"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
