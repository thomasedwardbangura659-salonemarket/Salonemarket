"use client";

import Link from "next/link";
import { useState } from "react";
import { useCart } from "@/components/cart/CartProvider";
import SignInPrompt from "@/components/auth/SignInPrompt";
import { formatOrderMoney } from "@/lib/orders";

export default function CartView() {
  const {
    authenticated,
    items,
    itemCount,
    subtotal,
    updateQuantity,
    removeItem,
    clear,
  } = useCart();
  const [promptOpen, setPromptOpen] = useState(false);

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
        <p className="mx-auto mt-2 max-w-md text-base text-muted">
          Add products to your cart, then place your order. Sample products are
          for preview only and cannot be ordered.
        </p>
        <Link
          href="/products"
          className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
        >
          Browse products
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
            className="inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold text-muted underline-offset-2 hover:text-red-700 hover:underline"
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
                  className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 py-2 text-sm font-semibold text-muted hover:bg-red-50 hover:text-red-700"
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
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-border text-lg font-bold transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                  >
                    −
                  </button>
                  <span
                    aria-label={`Quantity for ${item.title}`}
                    className="w-10 text-center text-base font-semibold tabular-nums"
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
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-border text-lg font-bold transition-colors hover:border-primary/40 hover:text-primary-text-hover disabled:cursor-not-allowed disabled:opacity-40"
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
            <dd className="text-muted">Pay the seller on delivery</dd>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-2 text-base">
            <dt className="font-semibold">Total</dt>
            <dd className="font-bold text-primary-text">
              {formatOrderMoney(subtotal)}
            </dd>
          </div>
        </dl>
        {authenticated ? (
          <Link
            href="/checkout"
            className="mt-5 inline-flex min-h-13 w-full items-center justify-center rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Go to checkout
          </Link>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setPromptOpen(true)}
              className="mt-5 inline-flex min-h-13 w-full items-center justify-center rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              Go to checkout
            </button>
            <p className="mt-2 text-center text-xs leading-relaxed text-muted">
              You will be asked to sign in. Your cart is saved on this device.
            </p>
          </>
        )}
        <Link
          href="/products"
          className="mt-2 inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-border px-5 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
        >
          Keep shopping
        </Link>
        <p className="mt-4 text-sm leading-relaxed text-muted">
          You can only order from one seller at a time. Prices and stock are
          checked again when you place your order. At checkout you can place
          your order on CTMarket or choose Proceed on WhatsApp to contact the
          seller directly.
        </p>
      </aside>

      <SignInPrompt
        open={promptOpen}
        onClose={() => setPromptOpen(false)}
        nextPath="/checkout"
        actionHint="Sign in to continue to checkout with the items in your cart."
        returnNote="You will continue to checkout after signing in or creating your account. Your cart stays saved on this device."
      />
    </div>
  );
}
