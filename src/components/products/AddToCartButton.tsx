"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { prepareProductWhatsAppContactAction } from "@/app/products/actions";
import SignInPrompt from "@/components/auth/SignInPrompt";
import { useCart } from "@/components/cart/CartProvider";
import WhatsAppContactDialog from "@/components/whatsapp/WhatsAppContactDialog";
import { productReturnPath, type BuyerAuthIntent } from "@/lib/auth-return";
import type { WhatsAppContactPreview } from "@/lib/whatsapp-order";

type AddToCartButtonProps = {
  listingId: string;
  slug: string;
  title: string;
  price: number;
  photoUrl: string | null;
  sellerName: string;
  sellerId?: string;
  stock: number;
  resumeIntent?: BuyerAuthIntent | null;
};

type PromptKind = "whatsapp";

export default function AddToCartButton({
  listingId,
  slug,
  title,
  price,
  photoUrl,
  sellerName,
  sellerId,
  stock,
  resumeIntent = null,
}: AddToCartButtonProps) {
  const router = useRouter();
  const { authenticated, addItem } = useCart();
  const [quantity, setQuantity] = useState(1);
  const [prompt, setPrompt] = useState<PromptKind | null>(null);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [whatsappPending, setWhatsappPending] = useState(false);
  const [whatsappError, setWhatsappError] = useState<string | null>(null);
  const [contactPreview, setContactPreview] =
    useState<WhatsAppContactPreview | null>(null);

  const maxQuantity = Math.min(Math.max(stock, 0), 100);

  function addSelection() {
    return addItem(
      {
        listingId,
        slug,
        title,
        price,
        photoUrl,
        sellerName,
        sellerId,
        stock,
      },
      quantity
    );
  }

  function showAddError(reason: string) {
    if (reason === "wrong-seller") {
      setMessage({
        tone: "error",
        text: "Your cart already has products from another seller. You can only order from one seller at a time - clear your cart to add this product.",
      });
      return;
    }
    if (reason === "out-of-stock") {
      setMessage({ tone: "error", text: "This product is out of stock." });
      return;
    }
    setMessage({
      tone: "error",
      text: "This product cannot be added to the cart right now.",
    });
  }

  function handleAdd() {
    const result = addSelection();
    if (result.ok) {
      setMessage({
        tone: "success",
        text: `${result.quantity} × ${title} in your cart.`,
      });
      return;
    }
    showAddError(result.reason);
  }

  function handleBuyNow() {
    const result = addSelection();
    if (result.ok) {
      router.push("/checkout");
      return;
    }
    showAddError(result.reason);
  }

  async function handleWhatsAppContact() {
    if (whatsappPending) return;
    setWhatsappError(null);
    if (!authenticated) {
      setPrompt("whatsapp");
      return;
    }
    setWhatsappPending(true);
    try {
      const formData = new FormData();
      formData.set("listingId", listingId);
      formData.set("slug", slug);
      formData.set("quantity", String(quantity));
      const result = await prepareProductWhatsAppContactAction(formData);
      if (result.status === "ready") {
        setContactPreview(result.preview);
      } else {
        setWhatsappError(result.message);
      }
    } catch {
      setWhatsappError(
        "We could not prepare your WhatsApp message right now. Please try again."
      );
    } finally {
      setWhatsappPending(false);
    }
  }

  const promptPath = productReturnPath(slug, "whatsapp");
  const promptHint = "Sign in to contact this seller on WhatsApp.";
  const promptReturnNote =
    "You will return to this product page after signing in or creating your account to view the seller's WhatsApp contact.";

  return (
    <div className="space-y-3">
      {authenticated && resumeIntent === "cart" ? (
        <p
          role="status"
          className="rounded-xl border border-primary/30 bg-primary-light px-4 py-3 text-sm font-medium leading-relaxed text-primary-text"
        >
          You are signed in. Continue where you left off - add {title} to your
          cart below.
        </p>
      ) : null}
      {authenticated && resumeIntent === "buy" ? (
        <p
          role="status"
          className="rounded-xl border border-primary/30 bg-primary-light px-4 py-3 text-sm font-medium leading-relaxed text-primary-text"
        >
          You are signed in. Continue where you left off - buy {title} now or
          add it to your cart below.
        </p>
      ) : null}
      {authenticated && resumeIntent === "whatsapp" ? (
        <p
          role="status"
          className="rounded-xl border border-primary/30 bg-primary-light px-4 py-3 text-sm font-medium leading-relaxed text-primary-text"
        >
          You are signed in. Continue where you left off - tap Contact Seller on
          WhatsApp below to view the seller&apos;s verified number.
        </p>
      ) : null}

      <div className="rounded-xl border border-border bg-gray-50 p-4">
        {maxQuantity < 1 ? (
          <>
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
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-white px-6 py-3 text-center text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
              >
                Back to products
              </Link>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              This product is currently out of stock and cannot be purchased.
              You can still contact the seller on WhatsApp to ask when it will
              be available again.
            </p>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-white px-3 py-2 text-base">
                <span className="text-sm font-medium text-muted">Quantity</span>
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
              <span className="text-xs text-muted">
                {maxQuantity} available · only one seller per order
              </span>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleBuyNow}
                className="inline-flex min-h-13 items-center justify-center rounded-xl bg-primary px-6 py-3 text-center text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                Buy Now
              </button>
              <button
                type="button"
                onClick={handleAdd}
                className="inline-flex min-h-13 items-center justify-center rounded-xl border-2 border-primary bg-white px-6 py-3 text-center text-base font-bold text-primary-text transition-colors hover:bg-primary-light"
              >
                Add to cart
              </button>
            </div>
          </>
        )}

        <button
          type="button"
          onClick={handleWhatsAppContact}
          disabled={whatsappPending}
          className="mt-3 inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-6 py-3 text-center text-base font-bold text-white transition-colors hover:bg-green-700 disabled:cursor-wait disabled:opacity-70"
        >
          <svg
            className="h-5 w-5 shrink-0"
            fill="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M12.04 2a9.9 9.9 0 0 0-8.52 14.96L2 22l5.18-1.46A9.9 9.9 0 1 0 12.04 2Zm0 18.02a8.1 8.1 0 0 1-4.13-1.13l-.3-.18-3.07.87.87-3-.2-.31a8.11 8.11 0 1 1 6.83 3.75Zm4.45-6.07c-.24-.12-1.44-.71-1.66-.79-.22-.08-.39-.12-.55.12-.16.25-.63.79-.77.95-.14.16-.28.18-.53.06a6.63 6.63 0 0 1-3.3-2.04 12.4 12.4 0 0 1-.91-1.14c-.1-.16-.01-.25.07-.33.07-.07.16-.2.25-.3.08-.1.11-.16.16-.27.06-.1.03-.2-.01-.28-.05-.08-.55-1.32-.75-1.81-.2-.48-.4-.41-.55-.42h-.47a.9.9 0 0 0-.65.3 2.74 2.74 0 0 0-.85 2.03c0 1.2.88 2.36 1 2.52.12.16 1.73 2.64 4.19 3.7.59.26 1.04.41 1.4.53.59.19 1.12.16 1.55.1.47-.07 1.44-.59 1.64-1.16.2-.57.2-1.06.14-1.16-.06-.1-.22-.16-.46-.28Z" />
          </svg>
          {whatsappPending
            ? "Getting seller contact…"
            : "Contact Seller on WhatsApp"}
        </button>
        {whatsappError ? (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-800"
          >
            {whatsappError}
          </div>
        ) : null}
        <p className="mt-2 text-center text-xs leading-relaxed text-muted">
          The seller&apos;s verified WhatsApp number is only shown after sign-in.
          Never send money before you have seen the item.
        </p>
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

      <Link
        href="/products"
        className="inline-flex min-h-11 items-center text-sm font-semibold text-muted hover:text-primary-text-hover"
      >
        ← Back to products
      </Link>

      <SignInPrompt
        open={prompt !== null}
        onClose={() => setPrompt(null)}
        nextPath={promptPath}
        actionHint={promptHint}
        returnNote={promptReturnNote}
      />

      {contactPreview ? (
        <WhatsAppContactDialog
          preview={contactPreview}
          title="Contact seller on WhatsApp"
          note="Opening WhatsApp contacts the seller directly about this product. It does not place an order or take a payment through CITYMarket, and stock is not reserved."
          onClose={() => setContactPreview(null)}
        />
      ) : null}
    </div>
  );
}
