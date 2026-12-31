"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useCart } from "@/components/cart/CartProvider";
import { placeOrderAction } from "@/app/account/orders/actions";
import { prepareWhatsAppOrderAction } from "@/app/account/orders/whatsapp-actions";
import WhatsAppOrderDialog from "@/components/checkout/WhatsAppOrderDialog";
import {
  formatOrderMoney,
  initialCheckoutState,
  type CheckoutState,
} from "@/lib/orders";
import type { WhatsAppOrderPreview } from "@/lib/whatsapp-order";

type LocationOption = {
  slug: string;
  name: string;
  localities: { slug: string; name: string }[];
};

type CheckoutFormProps = {
  locations: LocationOption[];
  defaults: {
    name: string;
    phone: string;
    district: string;
    locality: string;
  };
  databaseReady: boolean;
};

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex
    .slice(6, 8)
    .join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

export default function CheckoutForm({
  locations,
  defaults,
  databaseReady,
}: CheckoutFormProps) {
  const router = useRouter();
  const { items, subtotal, clear } = useCart();
  const [district, setDistrict] = useState(defaults.district);
  const [deliveryQuote, setDeliveryQuote] = useState<{
    listingId: string;
    fee: number | null;
    error: string | null;
  } | null>(null);
  const listingId = items[0]?.listingId;
  const currentDeliveryQuote =
    listingId && deliveryQuote?.listingId === listingId ? deliveryQuote : null;
  const deliveryFee = currentDeliveryQuote?.fee ?? null;
  const deliveryQuoteError = currentDeliveryQuote?.error ?? null;
  const deliveryQuoteLoading = Boolean(listingId) && currentDeliveryQuote === null;
  const [state, setState] = useState<CheckoutState>(initialCheckoutState);
  const [idempotencyKey] = useState(createIdempotencyKey);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const [whatsappPending, setWhatsappPending] = useState(false);
  const [whatsappError, setWhatsappError] = useState<string | null>(null);
  const [preview, setPreview] = useState<WhatsAppOrderPreview | null>(null);
  const closePreview = useCallback(() => setPreview(null), []);

  useEffect(() => {
    if (!listingId) return;
    let active = true;
    fetch(`/api/checkout/delivery-quote?listingId=${encodeURIComponent(listingId)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json() as { deliveryFee?: number; error?: string };
        if (!response.ok || typeof result.deliveryFee !== "number" || !Number.isFinite(result.deliveryFee)) {
          throw new Error(result.error || "Could not load the seller's delivery fee.");
        }
        if (active) {
          setDeliveryQuote({
            listingId,
            fee: result.deliveryFee,
            error: null,
          });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setDeliveryQuote({
            listingId,
            fee: null,
            error: error instanceof Error ? error.message : "Could not load delivery pricing.",
          });
        }
      });
    return () => { active = false; };
  }, [listingId]);

  const localities = district
    ? (locations.find((item) => item.slug === district)?.localities ?? [])
    : [];

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-white px-6 py-16 text-center">
        <h2 className="text-lg font-semibold">Nothing to check out</h2>
        <p className="mx-auto mt-2 max-w-md text-base text-muted">
          Your cart is empty. Add products to your cart before checking out.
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

  const fieldErrors = state.fieldErrors ?? {};

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || items.length === 0 || deliveryFee === null || deliveryQuoteLoading) return;
    const formData = new FormData(event.currentTarget);
    formData.set(
      "items",
      JSON.stringify(
        items.map((item) => ({
          listingId: item.listingId,
          quantity: item.quantity,
        }))
      )
    );
    formData.set("idempotencyKey", idempotencyKey);
    formData.set("expectedDeliveryFee", String(deliveryFee ?? ""));

    startTransition(async () => {
      const result = await placeOrderAction(initialCheckoutState, formData);
      if (result.status === "success" && result.orderId) {
        clear();
        router.push(`/account/orders/${result.orderId}`);
        return;
      }
      setState(result);
    });
  }

  async function handleWhatsAppClick() {
    const form = formRef.current;
    if (!form || whatsappPending || items.length === 0) return;
    setWhatsappError(null);
    const formData = new FormData(form);
    formData.set(
      "items",
      JSON.stringify(
        items.map((item) => ({
          listingId: item.listingId,
          quantity: item.quantity,
        }))
      )
    );
    setWhatsappPending(true);
    try {
      const result = await prepareWhatsAppOrderAction(formData);
      if (result.status === "ready") {
        setPreview(result.preview);
      } else {
        setWhatsappError(result.message);
      }
    } catch {
      setWhatsappError(
        "We could not prepare your WhatsApp order right now. Please try again."
      );
    } finally {
      setWhatsappPending(false);
    }
  }

  return (
    <>
    <form ref={formRef} onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {state.status === "error" && state.message ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {state.message}
          </div>
        ) : null}
        {!databaseReady ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Checkout is not available right now. Please try again later.
          </div>
        ) : null}

        <details className="group rounded-xl border border-border bg-white p-5">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 font-semibold text-foreground [&::-webkit-details-marker]:hidden">
            <span>+ Add contact and delivery details <span className="font-normal text-muted">(optional)</span></span>
            <span aria-hidden="true" className="text-xl text-muted transition-transform group-open:rotate-45">+</span>
          </summary>
          <p className="mt-2 text-sm text-muted">
            You can leave these details blank and arrange delivery directly with the seller.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="contactName" className="text-sm font-semibold text-foreground">Contact name</label>
              <input id="contactName" name="contactName" type="text" defaultValue={defaults.name} maxLength={120} autoComplete="name" placeholder="Your name" className="mt-1 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark" />
              {fieldErrors.contactName ? <p className="mt-1 text-sm text-red-700">{fieldErrors.contactName}</p> : null}
            </div>
            <div>
              <label htmlFor="contactPhone" className="text-sm font-semibold text-foreground">Phone number</label>
              <input id="contactPhone" name="contactPhone" type="tel" defaultValue={defaults.phone} maxLength={30} autoComplete="tel" placeholder="+232 76 123 456" className="mt-1 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark" />
              {fieldErrors.contactPhone ? <p className="mt-1 text-sm text-red-700">{fieldErrors.contactPhone}</p> : null}
            </div>
            <div>
              <label htmlFor="district" className="text-sm font-semibold text-foreground">District</label>
              <select id="district" name="district" value={district} onChange={(event) => setDistrict(event.target.value)} className="mt-1 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark">
                <option value="">Choose a district</option>
                {locations.map((location) => <option key={location.slug} value={location.slug}>{location.name}</option>)}
              </select>
              {fieldErrors.district ? <p className="mt-1 text-sm text-red-700">{fieldErrors.district}</p> : null}
            </div>
            <div>
              <label htmlFor="locality" className="text-sm font-semibold text-foreground">Town or community</label>
              <select id="locality" name="locality" key={district} defaultValue={district === defaults.district ? defaults.locality : ""} disabled={!district} className="mt-1 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:opacity-60">
                <option value="">Choose a town or community</option>
                {localities.map((locality) => <option key={locality.slug} value={locality.slug}>{locality.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="deliveryAddress" className="text-sm font-semibold text-foreground">Delivery address</label>
              <textarea id="deliveryAddress" name="deliveryAddress" rows={3} maxLength={300} placeholder="Street, landmark and any directions for the seller (optional)" className="mt-1 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark" />
              {fieldErrors.deliveryAddress ? <p className="mt-1 text-sm text-red-700">{fieldErrors.deliveryAddress}</p> : null}
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="buyerNote" className="text-sm font-semibold text-foreground">Order note <span className="font-normal text-muted">(optional)</span></label>
              <textarea id="buyerNote" name="buyerNote" rows={2} maxLength={500} placeholder="Anything the seller should know about this order" className="mt-1 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark" />
              {fieldErrors.buyerNote ? <p className="mt-1 text-sm text-red-700">{fieldErrors.buyerNote}</p> : null}
            </div>
          </div>
        </details>
      </div>

      <aside className="h-fit rounded-xl border border-border bg-white p-5 lg:sticky lg:top-24">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Your order</h2>
          <Link
            href="/cart"
            className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-primary-text hover:text-primary-text-hover"
          >
            Edit cart
          </Link>
        </div>
        <ul className="mt-4 divide-y divide-border text-sm">
          {items.map((item) => (
            <li key={item.listingId} className="flex justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="line-clamp-2 font-medium">{item.title}</p>
                <p className="text-xs text-muted">
                  {item.quantity} × {formatOrderMoney(item.price)}
                </p>
              </div>
              <span className="shrink-0 font-semibold">
                {formatOrderMoney(item.price * item.quantity)}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-muted">Products subtotal</span>
            <span className="font-semibold">{formatOrderMoney(subtotal)}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted">Seller delivery fee</span>
            <span className="font-semibold">
              {deliveryQuoteLoading ? "Checking…" : deliveryFee === null ? "Unavailable" : formatOrderMoney(deliveryFee)}
            </span>
          </div>
          <div className="flex justify-between gap-3 border-t border-border pt-2 text-base">
            <span className="font-bold">Total payable</span>
            <span className="font-bold text-primary-text">
              {deliveryFee === null ? "—" : formatOrderMoney(subtotal + deliveryFee)}
            </span>
          </div>
        </div>
        {deliveryQuoteError ? (
          <p role="alert" className="mt-2 text-sm text-red-700">{deliveryQuoteError}</p>
        ) : null}
        <p className="mt-2 text-sm text-muted">
          Seller: {items[0]?.sellerName}. The seller sets this flat delivery fee.
          Delivery is not paid online.
        </p>
        <button
          type="submit"
          disabled={pending || !databaseReady || deliveryFee === null || deliveryQuoteLoading}
          className="mt-4 inline-flex min-h-13 w-full items-center justify-center rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Placing order…" : "Place order"}
        </button>
        <p className="mt-4 text-sm leading-relaxed text-muted">
          The delivery fee is checked again when you place the order. Prices and stock are also rechecked. Online
          payment is not available yet — pay the seller directly when you
          receive the item. You can cancel your order while it is still
          waiting for the seller to confirm it.
        </p>

        <div className="mt-5 border-t border-border pt-4">
          <p className="text-center text-xs font-semibold uppercase tracking-wide text-muted">
            Or order directly with the seller
          </p>
          <button
            type="button"
            onClick={handleWhatsAppClick}
            disabled={whatsappPending || !databaseReady}
            className="mt-2 inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-5 py-3 text-base font-bold text-white transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {whatsappPending ? "Preparing WhatsApp order…" : "Proceed on WhatsApp"}
          </button>
          {whatsappError ? (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-700"
            >
              {whatsappError}
            </div>
          ) : null}
          <p className="mt-3 text-sm leading-relaxed text-muted">
            We will show a summary first. Proceeding opens WhatsApp with a
            message to the seller of these products. You are contacting the
            seller directly: no order is placed and no payment is completed
            through CTMarket, and stock is not reserved.
          </p>
        </div>
      </aside>
    </form>
    {preview ? (
      <WhatsAppOrderDialog preview={preview} onClose={closePreview} />
    ) : null}
    </>
  );
}
