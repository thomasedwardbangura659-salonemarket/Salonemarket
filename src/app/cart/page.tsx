import type { Metadata } from "next";
import Link from "next/link";
import CartView from "@/components/cart/CartView";

export const metadata: Metadata = {
  title: "Shopping Cart — CTMarket",
  description: "Review the listings in your CTMarket cart before checkout.",
};

export default function CartPage() {
  return (
    <div className="bg-gray-50">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-xs text-muted">
          <Link href="/" className="hover:text-primary-text-hover">
            Home
          </Link>
          <span className="mx-2">/</span>
          <Link href="/products" className="hover:text-primary-text-hover">
            Browse
          </Link>
          <span className="mx-2">/</span>
          <span className="text-foreground">Cart</span>
        </nav>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">Your cart</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Review your items before checkout. Prices are shown in new Leones
          (SLE).
        </p>
        <div className="mt-6">
          <CartView />
        </div>
      </div>
    </div>
  );
}
