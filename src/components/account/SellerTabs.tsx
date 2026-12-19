"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/account/seller", label: "Seller profile" },
  { href: "/account/seller/dashboard", label: "Dashboard" },
  { href: "/account/seller/inventory", label: "Inventory" },
  { href: "/account/seller/orders", label: "Orders" },
];

export default function SellerTabs() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Seller sections"
      className="flex flex-wrap gap-1 rounded-xl border border-border bg-white p-1.5"
    >
      {tabs.map((tab) => {
        const active =
          tab.href === "/account/seller"
            ? pathname === "/account/seller"
            : pathname.startsWith(tab.href);

        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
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
