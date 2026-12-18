import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Contact — CTMarket",
  description: "How to reach the CTMarket team.",
};

export default function ContactPage() {
  return (
    <div className="bg-gray-50">
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
          Contact
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          Talk to CTMarket
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted">
          CTMarket is preparing for public launch. Official support email
          and phone channels are not published yet, so we have not invented
          placeholder contact details here.
        </p>

        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          <section className="rounded-xl border border-border bg-white p-5">
            <h2 className="text-base font-semibold">Orders and accounts</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Sign in to review your orders, track their status and manage your
              profile. Sellers can confirm, fulfil or cancel orders from the
              seller dashboard.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href="/account/orders"
                className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                My orders →
              </Link>
              <Link
                href="/account/seller/dashboard"
                className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Seller dashboard →
              </Link>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-white p-5">
            <h2 className="text-base font-semibold">Buyer–seller messaging</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              In-app messaging is not connected yet. Order updates and delivery
              notes are shared through the order timeline, and the seller&apos;s
              store contact details appear on your order details page once an
              order is placed.
            </p>
          </section>
        </div>

        <div className="mt-8 rounded-xl border border-border bg-white p-6">
          <h2 className="text-lg font-semibold">While you are here</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Browse products and services from sellers across Sierra Leone, or
            read more about how the marketplace works.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href="/products"
              className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
            >
              Browse listings
            </Link>
            <Link
              href="/about"
              className="rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              About CTMarket
            </Link>
          </div>
        </div>

        <p className="mt-8 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs leading-relaxed text-blue-900">
          Before launch, the owner will replace this page with the marketplace
          support channels once they are active.
        </p>
      </div>
    </div>
  );
}
