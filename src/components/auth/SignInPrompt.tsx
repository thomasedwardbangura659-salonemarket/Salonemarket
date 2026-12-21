"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";

export default function SignInPrompt({
  open,
  onClose,
  nextPath,
  actionHint,
  returnNote = "You will return to this product page after signing in or creating your account.",
}: {
  open: boolean;
  onClose: () => void;
  nextPath: string;
  actionHint?: string;
  returnNote?: string;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter(
        (element) =>
          element.offsetParent !== null || element === document.activeElement
      );
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const loginHref = `/login?next=${encodeURIComponent(nextPath)}`;
  const registerHref = `/register?next=${encodeURIComponent(nextPath)}`;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/60 p-4 backdrop-blur-sm sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-white p-5 shadow-2xl outline-none sm:p-6"
      >
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close sign-in prompt"
          className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-gray-100 hover:text-foreground"
        >
          <svg
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M6 6l12 12M18 6L6 18"
            />
          </svg>
        </button>

        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-light text-primary-text">
          <svg
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15 3h4a1 1 0 011 1v16a1 1 0 01-1 1h-4M10 17l5-5-5-5M15 12H3"
            />
          </svg>
        </div>

        <h2
          id={titleId}
          className="mt-4 pr-10 text-xl font-bold tracking-tight text-foreground"
        >
          Sign in to continue
        </h2>
        <p
          id={descriptionId}
          className="mt-2 text-sm leading-relaxed text-muted"
        >
          Please sign in to your CITYMarket account to continue.
        </p>
        {actionHint ? (
          <p className="mt-2 text-sm leading-relaxed text-foreground">
            {actionHint}
          </p>
        ) : null}

        <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
          <Link
            href={loginHref}
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 py-3 text-center text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Login
          </Link>
          <Link
            href={registerHref}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border-2 border-primary bg-white px-5 py-3 text-center text-base font-bold text-primary-text transition-colors hover:bg-primary-light"
          >
            Create Account
          </Link>
        </div>

        <p className="mt-4 text-center text-xs leading-relaxed text-muted">
          {returnNote}
        </p>

        <button
          type="button"
          onClick={onClose}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
        >
          Not now
        </button>
      </div>
    </div>
  );
}
