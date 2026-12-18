"use client";

import Link from "next/link";
import { useCart } from "@/components/cart/CartProvider";
import { formatOrderMoney } from "@/lib/orders";

export default function CartView() {
  const { items, itemCount, subtotal, updateQuantity, removeItem, clear } =
    useCart();

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-white px-6 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary-light text-primary-text">
          <svg
            className="h-7 w-7"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 7H6"
            />
          </svg>
        </div>
        <h2 className="mt-4 text-lg font-semibold">Your cart is empty</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          Add live listings to your cart to check out. Sample listings are for
          preview only and cannot be ordered.
        </p>
        <Link
          href="/products"
          className="mt-6 inline-block rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Browse listings
        </Link>
      </div>
    );
  }

  const sellerName = items[0]?.sellerName ?? "";

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-3 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">
            {itemCount} {itemCount === 1 ? "item" : "items"} from{" "}
            <span className="font-semibold text-foreground">{sellerName}</span>
          </p>
          <button
            type="button"
            onClick={clear}
            className="text-xs font-semibold text-muted underline-offset-2 hover:text-red-700 hover:underline"
          >
            Clear cart
          </button>
        </div>

        {items.map((item) => (
          <div
            key={item.listingId}
            className="flex gap-3 rounded-xl border border-border bg-white p-3 sm:gap-4 sm:p-4"
          >
            <Link
              href={`/products/${item.slug}`}
              className="relative h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-primary-light/40 sm:h-24 sm:w-32"
            >
              {item.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.photoUrl}
                  alt={item.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-xs text-muted">
                  No photo
                </span>
              )}
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-start justify-between gap-2">
                <Link
                  href={`/products/${item.slug}`}
                  className="line-clamp-2 text-sm font-semibold hover:text-primary-text-hover"
                >
                  {item.title}
                </Link>
                <button
                  type="button"
                  onClick={() => removeItem(item.listingId)}
                  aria-label={`Remove ${item.title} from cart`}
                  className="shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold text-muted hover:bg-red-50 hover:text-red-700"
                >
                  Remove
                </button>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {formatOrderMoney(item.price)} each · {item.stock} in stock
              </p>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateQuantity(item.listingId, item.quantity - 1)
                    }
                    aria-label={`Decrease quantity of ${item.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-sm font-bold transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                  >
                    −
                  </button>
                  <span
                    aria-label={`Quantity for ${item.title}`}
                    className="w-8 text-center text-sm font-semibold tabular-nums"
                  >
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateQuantity(item.listingId, item.quantity + 1)
                    }
                    disabled={item.quantity >= Math.min(item.stock, 100)}
                    aria-label={`Increase quantity of ${item.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-sm font-bold transition-colors hover:border-primary/40 hover:text-primary-text-hover disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
                <span className="text-sm font-bold text-primary-text">
                  {formatOrderMoney(item.price * item.quantity)}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      <aside className="h-fit rounded-xl border border-border bg-white p-5 lg:sticky lg:top-24">
        <h2 className="text-base font-semibold">Order summary</h2>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <dt className="text-muted">Subtotal</dt>
            <dd className="font-semibold">{formatOrderMoney(subtotal)}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted">Delivery fee</dt>
            <dd className="text-muted">Not charged online</dd>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-2 text-base">
            <dt className="font-semibold">Total</dt>
            <dd className="font-bold text-primary-text">
              {formatOrderMoney(subtotal)}
            </dd>
          </div>
        </dl>
        <Link
          href="/checkout"
          className="mt-5 block rounded-lg bg-primary px-5 py-3 text-center text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Proceed to checkout
        </Link>
        <Link
          href="/products"
          className="mt-2 block rounded-lg border border-border px-5 py-2.5 text-center text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
        >
          Continue shopping
        </Link>
        <p className="mt-4 text-xs leading-relaxed text-muted">
          Orders are placed with one seller at a time. Prices and stock are
          re-checked by the server when you place your order.
        </p>
      </aside>
    </div>
  );
}
