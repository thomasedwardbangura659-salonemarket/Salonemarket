"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import SignOutButton from "@/components/account/SignOutButton";

const buyerTabs = [
  { href: "/products", label: "Browse Products" },
  { href: "/account", label: "My Account" },
  { href: "/account/favourites", label: "Favourites" },
  { href: "/account/history", label: "History" },
  { href: "/account/activities", label: "All Activities" },
  { href: "/account/orders", label: "My Orders" },
  { href: "/account/profile", label: "My Profile" },
  { href: "/account/seller", label: "Become a Seller" },
];

const sellerTabs = [
  { href: "/products", label: "Browse Products" },
  { href: "/account", label: "My Account" },
  { href: "/account/favourites", label: "Favourites" },
  { href: "/account/my-listings", label: "My Products" },
  { href: "/account/history", label: "History" },
  { href: "/account/activities", label: "All Activities" },
  { href: "/account/my-ads", label: "My Advertisements" },
  { href: "/account/seller/dashboard", label: "Seller Home" },
  { href: "/account/seller", label: "Seller Profile" },
  { href: "/account/orders", label: "My Orders" },
  { href: "/account/profile", label: "My Profile" },
  { href: "/advertisements/new", label: "+ Post an Advertisement" },
];

export default function AccountTabs({ isSeller = false }: { isSeller?: boolean }) {
  const pathname = usePathname();
  const tabs = isSeller ? sellerTabs : buyerTabs;

  function isActive(href: string) {
    if (href === "/account") return pathname === "/account";
    if (href === "/products") return pathname === "/products" || pathname.startsWith("/products/");
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const buttonClass = "inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-bold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2";

  return (
    <nav aria-label="Account dashboard navigation" className="mt-6 rounded-2xl border border-orange-200 bg-white p-3 shadow-sm">
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const active = isActive(tab.href);
          return (
            <Link key={tab.href} href={tab.href} aria-current={active ? "page" : undefined}
              className={`${buttonClass} ${active ? "border-orange-600 bg-orange-500 text-white hover:bg-orange-600" : "border-gray-300 bg-white text-gray-900 hover:border-orange-500 hover:bg-orange-50"}`}>
              {tab.label}
            </Link>
          );
        })}
        <SignOutButton className={`${buttonClass} border-red-300 bg-white text-red-700 hover:border-red-500 hover:bg-red-50 disabled:cursor-wait disabled:opacity-60`} />
      </div>
    </nav>
  );
}
