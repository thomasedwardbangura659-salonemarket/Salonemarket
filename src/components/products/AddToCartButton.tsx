"use client";

import Link from "next/link";
import { useState } from "react";
import { useCart } from "@/components/cart/CartProvider";

type AddToCartButtonProps = {
  listingId: string;
  slug: string;
  title: string;
  price: number;
  photoUrl: string | null;
  sellerName: string;
  stock: number;
};

export default function AddToCartButton({
  listingId,
  slug,
  title,
  price,
  photoUrl,
  sellerName,
  stock,
}: AddToCartButtonProps) {
  const { addItem } = useCart();
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const maxQuantity = Math.min(Math.max(stock, 0), 100);

  if (maxQuantity < 1) {
    return (
      <div className="flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          disabled
          className="cursor-not-allowed rounded-lg bg-gray-200 px-6 py-3 text-center text-sm font-semibold text-gray-500"
        >
          Out of stock
        </button>
        <Link
          href="/products"
          className="rounded-lg border border-border px-6 py-3 text-center text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
        >
          Back to listings
        </Link>
      </div>
    );
  }

  function handleAdd() {
    const result = addItem(
      {
        listingId,
        slug,
        title,
        price,
        photoUrl,
        sellerName,
        stock,
      },
      quantity
    );
    if (result.ok) {
      setMessage({
        tone: "success",
        text: `${result.quantity} × ${title} in your cart.`,
      });
      return;
    }
    if (result.reason === "wrong-seller") {
      setMessage({
        tone: "error",
        text: "Your cart already has items from another seller. Orders are placed with one seller at a time — clear your cart to add this item.",
      });
      return;
    }
    if (result.reason === "out-of-stock") {
      setMessage({ tone: "error", text: "This listing is out of stock." });
      return;
    }
    setMessage({
      tone: "error",
      text: "This listing cannot be added to the cart right now.",
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="flex items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-sm">
          <span className="text-muted">Qty</span>
          <input
            type="number"
            min={1}
            max={maxQuantity}
            value={quantity}
            onChange={(event) => {
              const parsed = Number.parseInt(event.target.value, 10);
              setQuantity(
                Number.isFinite(parsed)
                  ? Math.min(Math.max(parsed, 1), maxQuantity)
                  : 1
              );
              setMessage(null);
            }}
            aria-label="Quantity"
            className="w-16 rounded border border-border px-2 py-1 text-center text-sm font-semibold outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
          />
        </label>
        <button
          type="button"
          onClick={handleAdd}
          className="rounded-lg bg-primary px-6 py-3 text-center text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Add to cart
        </button>
        <Link
          href="/products"
          className="rounded-lg border border-border px-6 py-3 text-center text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
        >
          Back to listings
        </Link>
      </div>
      {message ? (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            message.tone === "success"
              ? "border-green-200 bg-green-50 text-green-800"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          <p>{message.text}</p>
          {message.tone === "success" ? (
            <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
              <Link href="/cart" className="underline hover:text-primary-text-hover">
                View cart
              </Link>
              <Link
                href="/checkout"
                className="underline hover:text-primary-text-hover"
              >
                Go to checkout
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
