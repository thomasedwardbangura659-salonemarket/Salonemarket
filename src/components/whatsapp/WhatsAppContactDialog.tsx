"use client";

import { useEffect, useState } from "react";
import { formatOrderMoney } from "@/lib/orders";
import type { WhatsAppContactPreview } from "@/lib/whatsapp-order";

type WhatsAppContactDialogProps = {
  preview: WhatsAppContactPreview;
  title?: string;
  note?: string;
  onClose: () => void;
};

export default function WhatsAppContactDialog({
  preview,
  title = "Contact seller on WhatsApp",
  note = "Opening WhatsApp contacts the seller directly. It does not place or change an order and no payment is taken through CITYMarket.",
  onClose,
}: WhatsAppContactDialogProps) {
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

  async function handleCopyMessage() {
    setCopyNote(null);
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard) {
        setCopyNote("Copying is not available on this device.");
        return;
      }
      await navigator.clipboard.writeText(preview.message);
      setCopyNote("Message copied.");
    } catch {
      setCopyNote(
        "The message could not be copied. Select it manually to copy."
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whatsapp-contact-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="whatsapp-contact-title"
              className="text-lg font-bold tracking-tight"
            >
              {title}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Check the seller and message before opening WhatsApp.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close WhatsApp contact"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl text-muted transition-colors hover:bg-gray-100 hover:text-foreground"
          >
            ×
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
          <p className="font-semibold">You are contacting the seller directly.</p>
          <p className="mt-1">{note}</p>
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
        </dl>

        {preview.product ? (
          <div className="mt-4 rounded-xl border border-border p-4">
            <h3 className="text-sm font-semibold">Product details</h3>
            <p className="mt-2 text-sm font-medium">{preview.product.title}</p>
            <p className="mt-1 text-sm text-muted">
              {preview.product.quantity} ×{" "}
              {formatOrderMoney(preview.product.unitPrice)} · Total{" "}
              {formatOrderMoney(preview.product.total)}
            </p>
            <a
              href={preview.product.productUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text underline hover:text-primary-text-hover"
            >
              View product page
            </a>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {preview.product.imageUrl
                ? "The WhatsApp message includes a public product image link; WhatsApp does not attach the image automatically."
                : "No publicly accessible product image is available to include in the message."}
            </p>
          </div>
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
            WhatsApp Web or the desktop app.
          </p>
          {openedWhatsApp ? (
            <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-center text-xs leading-relaxed text-green-900">
              WhatsApp was opened in a new tab or app. Your order on CITYMarket
              is only placed or changed through checkout or your order page.
            </p>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleCopyMessage}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Copy message
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Back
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
