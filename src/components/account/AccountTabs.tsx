"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/account", label: "My Account" },
  { href: "/account/favourites", label: "Favourites" },
  { href: "/account/my-listings", label: "My Products" },
  { href: "/account/my-ads", label: "My Advertisements" },
  { href: "/account/seller/dashboard", label: "Seller Home" },
  { href: "/account/seller", label: "Seller Profile" },
  { href: "/account/orders", label: "My Orders" },
  { href: "/account/profile", label: "My Profile" },
  { href: "/advertisements/new", label: "+ Post an Advertisement" },
];

export default function AccountTabs() {
  const pathname = usePathname();

  function isActive(href: string): boolean {
    if (href === "/account") return pathname === "/account";
    const matches = (target: string) =>
      pathname === target || pathname.startsWith(`${target}/`);
    if (!matches(href)) return false;
    return !tabs.some(
      (other) =>
        other.href !== href &&
        other.href.length > href.length &&
        matches(other.href)
    );
  }

  return (
    <nav
      aria-label="Account sections"
      className="mt-6 flex flex-wrap gap-1 rounded-xl border border-border bg-white p-1.5"
    >
      {tabs.map((tab) => {
        const active = isActive(tab.href);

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
