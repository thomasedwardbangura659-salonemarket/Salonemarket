"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import SignOutButton from "@/components/account/SignOutButton";
import { useCart } from "@/components/cart/CartProvider";

type HeaderUser = {
  name: string;
  email: string;
};

export default function HeaderClient({
  user,
  isFounder = false,
}: {
  user: HeaderUser | null;
  isFounder?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const router = useRouter();
  const { itemCount } = useCart();

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const query = String(formData.get("q") ?? "").trim();
    setMenuOpen(false);
    router.push(
      query ? `/products?q=${encodeURIComponent(query)}` : "/products"
    );
  }

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/80">
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex shrink-0 items-center">
          <Image
            src="/brand/ctmarket-logo.png"
            alt="CTMarket — Buy & Sell in Sierra Leone"
            width={1536}
            height={1024}
            sizes="(max-width: 640px) 112px, 128px"
            priority
            className="h-14 w-auto object-contain sm:h-16"
          />
        </Link>

        <form
          onSubmit={handleSearch}
          role="search"
          className="hidden flex-1 max-w-md md:block"
        >
          <div className="relative">
            <input
              type="search"
              name="q"
              placeholder="Search products, services..."
              aria-label="Search products and services"
              className="w-full rounded-lg border border-border bg-gray-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
            />
            <svg
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </div>
        </form>

        <nav className="hidden items-center gap-5 md:flex">
          <Link
            href="/products"
            className="text-sm font-medium text-foreground hover:text-primary-text-hover transition-colors"
          >
            Buy
          </Link>
          <Link
            href="/advertisements"
            className="text-sm font-medium text-foreground hover:text-primary-text-hover transition-colors"
          >
            Advertisements
          </Link>
          <Link
            href="/categories"
            className="text-sm font-medium text-foreground hover:text-primary-text-hover transition-colors"
          >
            Categories
          </Link>
          <Link
            href="/transport"
            className="text-sm font-medium text-foreground hover:text-primary-text-hover transition-colors"
          >
            Transport
          </Link>
          <Link
            href="/advertisements/new"
            className="text-sm font-medium text-foreground hover:text-primary-text-hover transition-colors"
          >
            Post an Ad
          </Link>
          <Link
            href="/sell"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-foreground hover:bg-primary-hover transition-colors"
          >
            Sell
          </Link>
          <Link
            href="/cart"
            aria-label={`Cart (${itemCount} ${itemCount === 1 ? "item" : "items"})`}
            className="relative flex h-9 w-9 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-gray-50 hover:text-primary-text-hover"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 7H6M9 20a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm9 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"
              />
            </svg>
            {itemCount > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-foreground">
                {itemCount > 99 ? "99+" : itemCount}
              </span>
            ) : null}
          </Link>
          {user ? (
            <>
              <Link
                href="/account"
                title={user.name || user.email}
                className="text-sm font-medium text-foreground hover:text-primary-text-hover transition-colors"
              >
                My account
              </Link>
              {isFounder ? (
                <Link
                  href="/admin"
                  className="rounded-lg border border-primary/30 bg-primary-light px-3 py-1.5 text-sm font-semibold text-primary-text transition-colors hover:border-primary/60"
                >
                  Admin
                </Link>
              ) : null}
              <SignOutButton className="text-sm font-medium text-muted transition-colors hover:text-foreground" />
            </>
          ) : (
            <Link
              href="/login"
              className="text-sm font-medium text-foreground hover:text-primary-text-hover transition-colors"
            >
              Login
            </Link>
          )}
        </nav>

        <div className="flex items-center gap-1 md:hidden">
          <Link
            href="/cart"
            aria-label={`Cart (${itemCount} ${itemCount === 1 ? "item" : "items"})`}
            className="relative flex h-10 w-10 items-center justify-center rounded-lg text-foreground"
            onClick={() => setMenuOpen(false)}
          >
            <svg
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 7H6M9 20a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm9 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"
              />
            </svg>
            {itemCount > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-foreground">
                {itemCount > 99 ? "99+" : itemCount}
              </span>
            ) : null}
          </Link>
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="flex h-10 w-10 items-center justify-center rounded-lg"
            aria-label="Toggle menu"
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {menuOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {menuOpen && (
        <div className="border-t border-border bg-white md:hidden">
          <div className="space-y-1 px-4 py-3">
            <form onSubmit={handleSearch} role="search" className="relative mb-3">
              <input
                type="search"
                name="q"
                placeholder="Search products..."
                aria-label="Search products"
                className="w-full rounded-lg border border-border bg-gray-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-primary-dark"
              />
              <svg
                className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </form>
            <Link href="/products" className="block rounded-lg px-3 py-2 text-base font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
              🛒 Buy Something
            </Link>
            <Link href="/sell" className="block rounded-lg px-3 py-2 text-base font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
              🏷️ Sell Something
            </Link>
            <Link href="/advertisements/new" className="block rounded-lg px-3 py-2 text-base font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
              📣 Post an Advertisement
            </Link>
            <Link href="/categories/services" className="block rounded-lg px-3 py-2 text-base font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
              🔧 Find a Service
            </Link>
            <Link href="/transport" className="block rounded-lg px-3 py-2 text-base font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
              Transport
            </Link>
            <Link href="/advertisements" className="block rounded-lg px-3 py-2 text-base font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
              📄 Advertisements &amp; Flyers
            </Link>
            <Link href="/categories" className="block rounded-lg px-3 py-2 text-base font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
              Categories
            </Link>
            <Link href="/cart" className="block rounded-lg px-3 py-2 text-base font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
              🛍️ Cart{itemCount > 0 ? ` (${itemCount})` : ""}
            </Link>
            <Link href="/sell" className="block rounded-lg bg-primary px-3 py-2.5 text-base font-bold text-foreground" onClick={() => setMenuOpen(false)}>
              + Sell a Product
            </Link>
            {user ? (
              <>
                <p className="border-t border-border px-3 pt-3 text-xs text-muted">
                  Signed in as {user.email}
                </p>
                {isFounder ? (
                  <Link
                    href="/admin"
                    className="block rounded-lg bg-primary-light px-3 py-2 text-sm font-semibold text-primary-text"
                    onClick={() => setMenuOpen(false)}
                  >
                    Founder admin
                  </Link>
                ) : null}
                <Link href="/account" className="block rounded-lg px-3 py-2 text-sm font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
                  My account
                </Link>
                <SignOutButton
                  className="block w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-muted hover:bg-gray-50"
                  onSignedOut={() => setMenuOpen(false)}
                />
              </>
            ) : (
              <Link href="/login" className="block rounded-lg px-3 py-2 text-sm font-medium hover:bg-gray-50" onClick={() => setMenuOpen(false)}>
                Login
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
