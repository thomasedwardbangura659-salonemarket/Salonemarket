"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/account", label: "Overview" },
  { href: "/account/profile", label: "Profile" },
  { href: "/account/seller", label: "Seller" },
  { href: "/account/my-listings", label: "My Listings" },
  { href: "/account/favourites", label: "Favourites" },
];

export default function AccountTabs() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Account sections"
      className="mt-6 flex gap-1 overflow-x-auto rounded-xl border border-border bg-white p-1"
    >
      {tabs.map((tab) => {
        const active =
          tab.href === "/account"
            ? pathname === "/account"
            : pathname.startsWith(tab.href);

        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              active
                ? "bg-primary-light text-primary-dark"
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
