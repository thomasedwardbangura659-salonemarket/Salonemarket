"use client";

import { useEffect, useState } from "react";
import { formatOrderMoney } from "@/lib/orders";
import type { WhatsAppOrderPreview } from "@/lib/whatsapp-order";

type WhatsAppOrderDialogProps = {
  preview: WhatsAppOrderPreview;
  onClose: () => void;
};

function extensionForType(type: string): string {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return "jpg";
}

export default function WhatsAppOrderDialog({
  preview,
  onClose,
}: WhatsAppOrderDialogProps) {
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [openedWhatsApp, setOpenedWhatsApp] = useState(false);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const canShareFiles =
    preview.imageUrls.length > 0 &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function";

  async function handleShareImages() {
    if (sharing) return;
    setImageNote(null);
    if (
      typeof navigator === "undefined" ||
      typeof navigator.share !== "function" ||
      typeof navigator.canShare !== "function"
    ) {
      setImageNote(
        "Sharing image files is not supported on this device or browser. The product image links are still included in the WhatsApp message."
      );
      return;
    }
    setSharing(true);
    try {
      const files: File[] = [];
      for (const url of preview.imageUrls.slice(0, 5)) {
        try {
          const response = await fetch(url);
          if (!response.ok) continue;
          const blob = await response.blob();
          if (!blob.type.startsWith("image/")) continue;
          files.push(
            new File(
              [blob],
              `ctmarket-product-${files.length + 1}.${extensionForType(blob.type)}`,
              { type: blob.type }
            )
          );
        } catch {
          // Skip images that cannot be fetched; remaining links stay in the message.
        }
      }
      if (files.length === 0) {
        setImageNote(
          "Product images could not be loaded for sharing. The product image links are still included in the WhatsApp message."
        );
        return;
      }
      if (!navigator.canShare({ files })) {
        setImageNote(
          "This device cannot share image files directly. The product image links are included in the WhatsApp message."
        );
        return;
      }
      await navigator.share({
        files,
        title: "CTMarket product images",
        text: `Product images for your enquiry to ${preview.sellerName} on CTMarket.`,
      });
    } catch (error) {
      const name = (error as { name?: string } | null)?.name;
      if (name !== "AbortError") {
        setImageNote(
          "Sharing did not complete. The product image links are included in the WhatsApp message."
        );
      }
    } finally {
      setSharing(false);
    }
  }

  async function handleCopyMessage() {
    setCopyNote(null);
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard) {
        setCopyNote("Copying is not available on this device.");
        return;
      }
      await navigator.clipboard.writeText(preview.message);
      setCopyNote("Order message copied.");
    } catch {
      setCopyNote("The message could not be copied. Select it manually to copy.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whatsapp-order-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="whatsapp-order-title"
              className="text-lg font-bold tracking-tight"
            >
              Confirm your WhatsApp order enquiry
            </h2>
            <p className="mt-1 text-sm text-muted">
              Check the details below before opening WhatsApp.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close WhatsApp order confirmation"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl text-muted transition-colors hover:bg-gray-100 hover:text-foreground"
          >
            ×
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
          <p className="font-semibold">You are contacting the seller directly.</p>
          <p className="mt-1">
            Opening WhatsApp does not place an order or complete a payment
            through CTMarket. Stock is not reserved and no payment is taken.
            Agree availability, delivery and payment directly with the seller.
            CTMarket does not process or guarantee payments made outside its
            payment system.
          </p>
        </div>

        <dl className="mt-4 space-y-2 rounded-xl border border-border bg-gray-50 p-4 text-sm">
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted">Seller</dt>
            <dd className="text-right font-semibold">{preview.sellerName}</dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted">Seller WhatsApp number</dt>
            <dd className="text-right font-semibold tabular-nums">
              {preview.sellerPhoneDisplay}
            </dd>
          </div>
          {preview.customerName ? (
            <div className="flex items-start justify-between gap-4">
              <dt className="text-muted">Customer</dt>
              <dd className="text-right font-medium">{preview.customerName}</dd>
            </div>
          ) : null}
        </dl>

        <ul className="mt-4 divide-y divide-border rounded-xl border border-border text-sm">
          {preview.items.map((item) => (
            <li key={item.listingId} className="flex justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="font-medium">{item.title}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {item.quantity} × {formatOrderMoney(item.unitPrice)}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {item.imageUrl
                    ? "Product image link included in message"
                    : "No public image link available for this product"}
                </p>
              </div>
              <span className="shrink-0 font-semibold">
                {formatOrderMoney(item.lineTotal)}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex items-center justify-between text-base">
          <span className="font-semibold">Total</span>
          <span className="font-bold text-primary-text">
            {formatOrderMoney(preview.total)}
          </span>
        </div>

        {preview.deliveryLocation || preview.deliveryInstructions ? (
          <dl className="mt-4 space-y-2 rounded-xl border border-border p-4 text-sm">
            {preview.deliveryLocation ? (
              <div>
                <dt className="text-muted">Delivery location</dt>
                <dd className="mt-0.5 font-medium">
                  {preview.deliveryLocation}
                </dd>
              </div>
            ) : null}
            {preview.deliveryInstructions ? (
              <div>
                <dt className="text-muted">Delivery instructions</dt>
                <dd className="mt-0.5 whitespace-pre-line font-medium">
                  {preview.deliveryInstructions}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        <div className="mt-4 rounded-xl border border-border bg-gray-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Message preview
          </p>
          <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-foreground">
            {preview.message}
          </pre>
        </div>

        <div className="mt-5 space-y-2">
          <a
            href={preview.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpenedWhatsApp(true)}
            className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-5 py-3 text-base font-bold text-white transition-colors hover:bg-green-700"
          >
            Continue to WhatsApp
          </a>
          <p className="text-center text-xs text-muted">
            On a phone this opens the WhatsApp app. On a computer it opens
            WhatsApp Web or the desktop app. WhatsApp click-to-chat does not
            attach image files automatically — the message includes product
            image links.
          </p>
          {openedWhatsApp ? (
            <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-center text-xs leading-relaxed text-green-900">
              WhatsApp was opened in a new tab or app. Your order is only
              placed on CTMarket if you complete the normal checkout.
            </p>
          ) : null}

          {canShareFiles ? (
            <button
              type="button"
              onClick={handleShareImages}
              disabled={sharing}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-border px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {sharing
                ? "Preparing images…"
                : `Share product images (${preview.imageUrls.length})`}
            </button>
          ) : (
            <p className="text-center text-xs leading-relaxed text-muted">
              {preview.imageUrls.length === 0
                ? "No publicly accessible product image links are available for these products, so the message does not include images."
                : "Sharing image files is not available on this device. The product image links are included in the message."}
            </p>
          )}
          {imageNote ? (
            <p className="text-center text-xs leading-relaxed text-muted">
              {imageNote}
            </p>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleCopyMessage}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Copy order message
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Back to checkout
            </button>
          </div>
          {copyNote ? (
            <p className="text-center text-xs text-muted">{copyNote}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
