"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import SignOutButton from "@/components/account/SignOutButton";
import { useCart } from "@/components/cart/CartProvider";
import type { HeaderNavModel, NavLinkItem } from "@/lib/navigation";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function desktopLinkClass(link: NavLinkItem): string {
  const base =
    "inline-flex min-h-10 items-center justify-center rounded-xl border px-4 py-2 text-sm font-semibold tracking-[0.01em] shadow-sm transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";
  if (link.tone === "primary") {
    return `${base} border-primary bg-primary text-white hover:-translate-y-0.5 hover:bg-primary-hover hover:shadow-md`;
  }
  return `${base} border-orange-200 bg-white text-slate-800 hover:-translate-y-0.5 hover:border-primary hover:bg-orange-50 hover:text-primary-text-hover hover:shadow-md`;
}

function mobileLinkClass(link: NavLinkItem): string {
  const base =
    "flex min-h-12 w-full items-center rounded-xl border px-4 py-3 text-[15px] font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";
  if (link.tone === "primary") {
    return `${base} border-primary bg-primary text-white hover:bg-primary-hover`;
  }
  return `${base} border-orange-200 bg-white text-slate-800 hover:border-primary hover:bg-orange-50 hover:text-primary-text-hover`;
}

function PersonIcon() {
  return (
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
        d="M12 12a4 4 0 100-8 4 4 0 000 8zm-7 8a7 7 0 0114 0"
      />
    </svg>
  );
}

export default function HeaderClient({ model }: { model: HeaderNavModel }) {
  const [openPath, setOpenPath] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const menuOpen = openPath === pathname;
  const { itemCount } = useCart();
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const cartLabel = `Cart (${itemCount} ${itemCount === 1 ? "item" : "items"})`;

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpenPath(null);
    if (restoreFocus) {
      requestAnimationFrame(() => menuTriggerRef.current?.focus());
    }
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    closeButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
        return;
      }
      if (event.key !== "Tab" || !menuPanelRef.current) return;
      const focusable = Array.from(
        menuPanelRef.current.querySelectorAll<HTMLElement>(
          FOCUSABLE_SELECTOR
        )
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen, closeMenu]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const query = String(formData.get("q") ?? "").trim();
    closeMenu();
    router.push(
      query ? `/products?q=${encodeURIComponent(query)}` : "/products"
    );
  }

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border bg-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:h-20 sm:gap-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex shrink-0 items-center">
          <Image
            src="/brand/ctmarket-logo.png"
            alt="CTMarket - Buy & Sell in Sierra Leone"
            width={1536}
            height={1024}
            sizes="(max-width: 640px) 112px, 128px"
            priority
            className="h-12 w-auto object-contain sm:h-14"
          />
        </Link>

        <form
          onSubmit={handleSearch}
          role="search"
          className="hidden min-w-0 max-w-md flex-1 md:block"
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
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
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

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {model.account.authenticated ? (
            <Link
              href="/account/inbox"
              aria-label="Messages and order inbox"
              title="Messages and order inbox"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-orange-200 bg-white px-2.5 text-sm font-semibold text-slate-800 transition-colors hover:border-primary hover:bg-orange-50 hover:text-primary-text-hover sm:px-3"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 6.75A2.25 2.25 0 015.25 4.5h13.5A2.25 2.25 0 0121 6.75v10.5a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 17.25V6.75z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="m4 6 8 6 8-6" />
              </svg>
              <span>Inbox</span>
            </Link>
          ) : null}
          {model.account.authenticated ? (
            <Link
              href="/account"
              aria-label="My account"
              title="My account"
              className="relative flex h-10 w-10 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-primary-light hover:text-primary-text"
            >
              <PersonIcon />
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary"
              />
            </Link>
          ) : (
            <Link
              href="/login"
              aria-label="Login"
              className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-light hover:text-primary-text"
            >
              <PersonIcon />
              <span>Login</span>
            </Link>
          )}

          {!model.account.authenticated ? (
            <Link
              href="/register?choose=1"
              aria-label="Create a buyer or seller account"
              title="Create account"
              className="inline-flex min-h-10 items-center justify-center rounded-lg px-1.5 text-xs font-semibold text-primary-text transition-colors hover:bg-primary-light hover:text-primary-text-hover sm:px-2 sm:text-sm"
            >
              <span className="sm:hidden">Join</span>
              <span className="hidden sm:inline">Create account</span>
            </Link>
          ) : null}

          <Link
            href="/cart"
            aria-label={cartLabel}
            className="relative flex h-10 w-10 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-primary-light hover:text-primary-text"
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
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-foreground"
              >
                {itemCount > 99 ? "99+" : itemCount}
              </span>
            ) : null}
          </Link>

          <button
            ref={menuTriggerRef}
            type="button"
            onClick={() => {
              if (menuOpen) closeMenu(true);
              else setOpenPath(pathname);
            }}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            aria-label={
              menuOpen ? "Close navigation menu" : "Open navigation menu"
            }
            className="flex h-10 w-10 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-primary-light hover:text-primary-text xl:hidden"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              {menuOpen ? (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              ) : (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6h16M4 12h16M4 18h16"
                />
              )}
            </svg>
          </button>
        </div>
      </div>

      <div className="border-t border-border px-4 py-2 sm:px-6 md:hidden">
        <form
          onSubmit={handleSearch}
          role="search"
          aria-label="Search CITYMarket"
          className="mx-auto max-w-7xl"
        >
          <div className="relative">
            <input
              type="search"
              name="q"
              placeholder="Search products, services..."
              aria-label="Search products and services"
              className="min-h-11 w-full rounded-lg border border-border bg-gray-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
            />
            <svg
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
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
      </div>

      <div className="hidden border-t border-border xl:block">
        <nav
          aria-label="Primary"
          className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6 lg:px-8"
        >
          <Link href="/accessibility" className="inline-flex min-h-10 items-center justify-center rounded-xl border border-orange-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary hover:bg-orange-50 hover:shadow-md">Accessibility</Link>
          {model.sections.map((section) => (
            <div
              key={section.id}
              className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${
                section.id === "account" ? "xl:ml-auto" : ""
              }`}
            >
              <ul className="flex flex-wrap items-center gap-x-2 gap-y-2">
                {section.links.map((link) => (
                  <li key={link.key}>
                    <Link href={link.href} className={desktopLinkClass(link)}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
              {section.id === "account" && model.account.authenticated ? (
                <SignOutButton
                  label="Logout"
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:border-primary hover:bg-orange-50 hover:text-primary-text-hover"
                />
              ) : null}
            </div>
          ))}
        </nav>
      </div>

      {menuOpen ? (
        <div
          ref={menuPanelRef}
          id="mobile-navigation"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-menu-title"
          className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-white xl:hidden"
        >
          <div className="mx-auto w-full max-w-2xl px-4 pb-8 pt-4 sm:px-6">
            <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
              <h2
                id="mobile-menu-title"
                className="text-sm font-semibold uppercase tracking-[0.14em] text-foreground"
              >
                Menu
              </h2>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => closeMenu(true)}
                aria-label="Close menu"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-muted transition-colors hover:bg-primary-light hover:text-primary-text"
              >
                <svg
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
                Close
              </button>
            </div>

            <nav aria-label="Mobile navigation" className="mt-2">
              <Link href="/accessibility" onClick={() => closeMenu()} className="flex min-h-12 w-full items-center rounded-xl border border-orange-200 bg-white px-4 py-3 text-[15px] font-semibold text-slate-800 shadow-sm transition-colors hover:border-primary hover:bg-orange-50 hover:text-primary-text-hover">Accessibility settings</Link>
              {model.sections.map((section) => (
                <div
                  key={section.id}
                  className="border-b border-border py-4 last:border-b-0"
                >
                  <h3 className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                    {section.heading}
                  </h3>
                  {section.id === "account" &&
                  model.account.authenticated &&
                  model.account.email ? (
                    <p className="mt-1 truncate px-1 text-xs text-muted">
                      Signed in as {model.account.email}
                    </p>
                  ) : null}
                  <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {section.links.map((link) => (
                      <li key={link.key}>
                        <Link
                          href={link.href}
                          onClick={() => closeMenu()}
                          className={mobileLinkClass(link)}
                        >
                          {link.label}
                        </Link>
                      </li>
                    ))}
                    {section.id === "account" &&
                    model.account.authenticated ? (
                      <li>
                        <SignOutButton
                          label="Logout"
                          className="flex min-h-12 w-full items-center rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-[15px] font-semibold text-slate-700 shadow-sm transition-colors hover:border-primary hover:bg-orange-50 hover:text-primary-text-hover"
                          onSignedOut={() => closeMenu()}
                        />
                      </li>
                    ) : null}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        </div>
      ) : null}

      {menuOpen ? (
        <span role="status" aria-live="polite" className="sr-only">
          Navigation menu opened
        </span>
      ) : null}
    </header>
  );
}
