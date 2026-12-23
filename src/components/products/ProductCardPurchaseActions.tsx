"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { useCart } from "@/components/cart/CartProvider";

type ProductCardPurchaseActionsProps = {
  listingId: string;
  slug: string;
  title: string;
  price: number;
  photoUrl: string | null;
  sellerName: string;
  sellerId?: string;
  stock: number;
};

export default function ProductCardPurchaseActions({
  listingId,
  slug,
  title,
  price,
  photoUrl,
  sellerName,
  sellerId,
  stock,
}: ProductCardPurchaseActionsProps) {
  const router = useRouter();
  const { addItem } = useCart();
  const [message, setMessage] = useState<string | null>(null);
  const available = Math.max(0, Math.min(stock, 100));

  function addToCart() {
    const result = addItem(
      {
        listingId,
        slug,
        title,
        price,
        photoUrl,
        sellerName,
        sellerId,
        stock: available,
      },
      1
    );
    if (!result.ok) {
      setMessage(
        result.reason === "wrong-seller"
          ? "Your cart already has products from another seller."
          : result.reason === "out-of-stock"
            ? "This product is out of stock."
            : "This product cannot be added to the cart."
      );
      return false;
    }

    setMessage(`${title} added to your cart.`);
    return true;
  }

  function buyNow() {
    if (addToCart()) router.push("/checkout");
  }

  if (available < 1) {
    return (
      <p className="border-t border-border px-3 py-2 text-center text-xs font-semibold text-muted">
        Out of stock
      </p>
    );
  }

  return (
    <div className="border-t border-border p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={addToCart}
          aria-label={`Add ${title} to cart`}
          className="inline-flex min-h-10 items-center justify-center rounded-lg border border-primary px-3 py-2 text-sm font-semibold text-primary-text transition-colors hover:bg-primary-light"
        >
          Add to cart
        </button>
        <button
          type="button"
          onClick={buyNow}
          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Buy Now
        </button>
      </div>
      {message ? (
        <p role="status" className="mt-2 text-xs leading-relaxed text-muted">
          {message}
          {message.includes("added to your cart") ? (
            <>
              {" "}
              <Link
                href="/cart"
                className="font-semibold text-primary-text underline hover:text-primary-text-hover"
              >
                View cart
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
