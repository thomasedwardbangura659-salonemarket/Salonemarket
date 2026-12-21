"use client";

import Link from "next/link";
import { useState } from "react";
import SignInPrompt from "@/components/auth/SignInPrompt";
import { useCart } from "@/components/cart/CartProvider";
import { productReturnPath, type BuyerAuthIntent } from "@/lib/auth-return";

type AddToCartButtonProps = {
  listingId: string;
  slug: string;
  title: string;
  price: number;
  photoUrl: string | null;
  sellerName: string;
  stock: number;
  resumeIntent?: BuyerAuthIntent | null;
};

export default function AddToCartButton({
  listingId,
  slug,
  title,
  price,
  photoUrl,
  sellerName,
  stock,
  resumeIntent = null,
}: AddToCartButtonProps) {
  const { authenticated, addItem } = useCart();
  const [quantity, setQuantity] = useState(1);
  const [promptOpen, setPromptOpen] = useState(false);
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
          className="inline-flex min-h-12 cursor-not-allowed items-center justify-center rounded-xl bg-gray-200 px-6 py-3 text-center text-base font-semibold text-gray-500"
        >
          Out of stock
        </button>
        <Link
          href="/products"
          className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-6 py-3 text-center text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
        >
          Back to products
        </Link>
      </div>
    );
  }

  function handleAdd() {
    if (!authenticated) {
      setMessage(null);
      setPromptOpen(true);
      return;
    }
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
        text: "Your cart already has products from another seller. You can only order from one seller at a time — clear your cart to add this product.",
      });
      return;
    }
    if (result.reason === "out-of-stock") {
      setMessage({ tone: "error", text: "This product is out of stock." });
      return;
    }
    setMessage({
      tone: "error",
      text: "This product cannot be added to the cart right now.",
    });
  }

  return (
    <div className="space-y-3">
      {authenticated && resumeIntent === "cart" ? (
        <p
          role="status"
          className="rounded-xl border border-primary/30 bg-primary-light px-4 py-3 text-sm font-medium leading-relaxed text-primary-text"
        >
          You are signed in. Continue where you left off — add {title} to your
          cart below.
        </p>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-white px-3 py-2 text-base">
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
            className="h-10 w-16 rounded-lg border border-border px-2 text-center text-base font-semibold outline-none focus:border-primary-dark focus:ring-1 focus:ring-primary-dark"
          />
        </label>
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-center text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
        >
          Add to cart
        </button>
        <Link
          href="/products"
          className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-6 py-3 text-center text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
        >
          Back to products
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
            <div className="mt-2 flex flex-wrap gap-2 text-sm font-semibold">
              <Link
                href="/cart"
                className="inline-flex min-h-11 items-center rounded-lg px-2 underline hover:text-primary-text-hover"
              >
                View cart
              </Link>
              <Link
                href="/checkout"
                className="inline-flex min-h-11 items-center rounded-lg px-2 underline hover:text-primary-text-hover"
              >
                Go to checkout
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}
      <SignInPrompt
        open={promptOpen}
        onClose={() => setPromptOpen(false)}
        nextPath={productReturnPath(slug, "cart")}
        actionHint="Sign in to add this product to your cart and continue to checkout."
      />
    </div>
  );
}
