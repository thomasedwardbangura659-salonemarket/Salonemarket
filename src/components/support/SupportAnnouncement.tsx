"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { claimSupportAnnouncementAction } from "@/app/account/support-announcement-actions";

const SUPPORT_PHONE_DISPLAY = "+23275510721";
const SUPPORT_PHONE_DIAL = "tel:+23275510721";
const SUPPORT_WHATSAPP_URL = "https://wa.me/23275510721";
const SUPPORT_EMAIL = "spycenter.sl@gmail.com";
const SUPPORT_EMAIL_URL = "mailto:spycenter.sl@gmail.com";

const VISIBLE_MS = 10_000;
const POLL_MS = 30_000;
const FORM_QUIET_MS = 15_000;

const BLOCKED_PREFIXES = [
  "/checkout",
  "/accept-policies",
  "/login",
  "/register",
  "/auth",
  "/forgot-password",
  "/reset-password",
];

function isBlockedPath(pathname: string): boolean {
  return BLOCKED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function isSafeMoment(): boolean {
  if (typeof document === "undefined") return false;
  if (document.visibilityState !== "visible") return false;
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false;

  const active = document.activeElement as HTMLElement | null;
  if (active) {
    const tag = active.tagName;
    if (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      active.isContentEditable
    ) {
      return false;
    }
  }
  return true;
}

// Africa/Freetown is UTC+0 all year, so the two daily windows are 09:00 and
// 18:00 UTC. The database clock still decides eligibility; this only wakes
// the client up promptly at the boundary.
function msUntilNextWindow(): number {
  const now = new Date();
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 9, 0, 0, 0)
  );
  if (now.getTime() >= next.getTime()) {
    next.setUTCHours(18, 0, 0, 0);
  }
  if (now.getTime() >= next.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
    next.setUTCHours(9, 0, 0, 0);
  }
  return Math.max(1_000, next.getTime() - now.getTime() + 2_000);
}

type SupportAnnouncementProps = {
  authenticated: boolean;
};

export default function SupportAnnouncement({
  authenticated,
}: SupportAnnouncementProps) {
  const pathname = usePathname() || "/";
  const [visible, setVisible] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const visibleRef = useRef(false);
  const dialogOpenRef = useRef(false);
  const busyUntilRef = useRef(0);
  const inflightRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const dialogCloseRef = useRef<HTMLButtonElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const hideAnnouncement = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    visibleRef.current = false;
    setVisible(false);
  }, []);

  const showAnnouncement = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    visibleRef.current = true;
    setVisible(true);
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      visibleRef.current = false;
      setVisible(false);
    }, VISIBLE_MS);
  }, []);

  const openDetails = useCallback(() => {
    hideAnnouncement();
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogOpenRef.current = true;
    setDialogOpen(true);
  }, [hideAnnouncement]);

  const closeDetails = useCallback(() => {
    dialogOpenRef.current = false;
    setDialogOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!authenticated) return;

    const handleFormSubmit = () => {
      busyUntilRef.current = Date.now() + FORM_QUIET_MS;
      if (visibleRef.current) hideAnnouncement();
    };
    document.addEventListener("submit", handleFormSubmit, true);
    return () => document.removeEventListener("submit", handleFormSubmit, true);
  }, [authenticated, hideAnnouncement]);

  useEffect(() => {
    if (isBlockedPath(pathname) && visibleRef.current) {
      hideAnnouncement();
    }
  }, [pathname, hideAnnouncement]);

  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;
    let pollId: number | null = null;
    let boundaryId: number | null = null;

    const tryClaim = async () => {
      if (cancelled || inflightRef.current) return;
      if (visibleRef.current || dialogOpenRef.current) return;
      if (isBlockedPath(window.location.pathname)) return;
      if (Date.now() < busyUntilRef.current) return;
      if (!isSafeMoment()) return;

      inflightRef.current = true;
      try {
        const result = await claimSupportAnnouncementAction();
        if (cancelled) return;
        if (result.show) showAnnouncement();
      } catch {
        // Transient failure: leave the window unclaimed and retry on the next tick.
      } finally {
        inflightRef.current = false;
      }
    };

    const scheduleBoundary = () => {
      boundaryId = window.setTimeout(() => {
        void tryClaim();
        scheduleBoundary();
      }, msUntilNextWindow());
    };

    pollId = window.setInterval(() => {
      void tryClaim();
    }, POLL_MS);
    scheduleBoundary();
    void tryClaim();

    return () => {
      cancelled = true;
      if (pollId !== null) window.clearInterval(pollId);
      if (boundaryId !== null) window.clearTimeout(boundaryId);
    };
  }, [authenticated, pathname, showAnnouncement]);

  useEffect(() => {
    if (!dialogOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogCloseRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDetails();
        return;
      }
      if (event.key !== "Tab") return;
      const container = dialogRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      restoreFocusRef.current?.focus?.();
    };
  }, [dialogOpen, closeDetails]);

  if (!authenticated) return null;

  return (
    <>
      {visible && !dialogOpen ? (
        <aside
          data-testid="support-announcement"
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-md sm:inset-x-auto sm:right-6 sm:bottom-6 sm:mx-0 sm:w-[380px]"
        >
          <div className="relative overflow-hidden rounded-2xl border border-primary/30 bg-white shadow-xl ring-1 ring-primary/10">
            <button
              type="button"
              data-testid="support-announcement-open"
              onClick={openDetails}
              className="block max-h-[70vh] w-full overflow-y-auto px-4 pb-3 pt-4 text-left transition-colors hover:bg-primary-light/40"
            >
              <span className="block pr-8 text-sm font-bold text-primary-text">
                Support CITYMarket
              </span>
              <span className="mt-2 block text-[13px] leading-relaxed text-foreground">
                Your voluntary donation helps us maintain, improve and expand
                this service.
              </span>
              <span className="mt-3 block text-[13px] leading-relaxed text-foreground">
                WhatsApp/Phone: {SUPPORT_PHONE_DISPLAY}
              </span>
              <span className="mt-1 block text-[13px] leading-relaxed text-foreground">
                Email: {SUPPORT_EMAIL}
              </span>
              <span className="mt-2 block text-xs font-semibold text-primary-text">
                Tap to view support details →
              </span>
            </button>
            <button
              type="button"
              data-testid="support-announcement-close"
              onClick={hideAnnouncement}
              aria-label="Dismiss support announcement"
              className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-primary-light hover:text-foreground"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="currentColor"
                className="h-4 w-4"
              >
                <path d="M5.3 4.3a1 1 0 0 1 1.4 0L10 7.6l3.3-3.3a1 1 0 1 1 1.4 1.4L11.4 9l3.3 3.3a1 1 0 0 1-1.4 1.4L10 10.4l-3.3 3.3a1 1 0 0 1-1.4-1.4L8.6 9 5.3 5.7a1 1 0 0 1 0-1.4Z" />
              </svg>
            </button>
            <div
              aria-hidden="true"
              className="h-1 w-full origin-left bg-primary"
              style={{
                animation: "support-announcement-progress 10s linear forwards",
              }}
            />
          </div>
        </aside>
      ) : null}

      {dialogOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-gray-900/50 p-4 backdrop-blur-sm sm:items-center"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeDetails();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="support-details-title"
            aria-describedby="support-details-description"
            data-testid="support-details-dialog"
            className="w-full max-w-md rounded-2xl border border-primary/30 bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-light text-primary-text"
                >
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-5 w-5"
                  >
                    <path d="M10 17.5 8.7 16.3C4.4 12.4 1.6 9.8 1.6 6.6A4.4 4.4 0 0 1 6 2.2c1.5 0 2.9.7 4 1.8a5.4 5.4 0 0 1 4-1.8 4.4 4.4 0 0 1 4.4 4.4c0 3.2-2.8 5.8-7.1 9.7L10 17.5Z" />
                  </svg>
                </span>
                <h2
                  id="support-details-title"
                  className="text-lg font-bold text-foreground"
                >
                  Support CITYMarket
                </h2>
              </div>
              <button
                ref={dialogCloseRef}
                type="button"
                onClick={closeDetails}
                aria-label="Close support details"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-gray-100 hover:text-foreground"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-4 w-4"
                >
                  <path d="M5.3 4.3a1 1 0 0 1 1.4 0L10 7.6l3.3-3.3a1 1 0 1 1 1.4 1.4L11.4 9l3.3 3.3a1 1 0 0 1-1.4 1.4L10 10.4l-3.3 3.3a1 1 0 0 1-1.4-1.4L8.6 9 5.3 5.7a1 1 0 0 1 0-1.4Z" />
                </svg>
              </button>
            </div>

            <p
              id="support-details-description"
              className="mt-3 text-sm leading-relaxed text-muted"
            >
              CITYMarket is a service built to make buying, selling and
              connecting easier for everyone. Your voluntary donation helps us
              maintain, improve and expand this service. CITYMarket does not
              collect donations through this website — please reach us directly
              using the contact details below.
            </p>

            <dl className="mt-4 space-y-2.5 rounded-xl border border-border bg-gray-50 p-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="font-medium text-muted">WhatsApp / Phone</dt>
                <dd>
                  <a
                    href={SUPPORT_PHONE_DIAL}
                    className="font-semibold text-foreground hover:text-primary-text-hover"
                  >
                    {SUPPORT_PHONE_DISPLAY}
                  </a>
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="font-medium text-muted">Email</dt>
                <dd className="break-all">
                  <a
                    href={SUPPORT_EMAIL_URL}
                    className="font-semibold text-foreground hover:text-primary-text-hover"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                </dd>
              </div>
            </dl>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <a
                data-testid="support-whatsapp-link"
                href={SUPPORT_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
              >
                Contact us on WhatsApp
              </a>
              <a
                data-testid="support-email-link"
                href={SUPPORT_EMAIL_URL}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-primary bg-white px-4 py-2.5 text-sm font-semibold text-primary-text transition-colors hover:bg-primary-light"
              >
                Send us an email
              </a>
            </div>

            <button
              type="button"
              onClick={closeDetails}
              className="mt-2 inline-flex min-h-10 w-full items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-muted transition-colors hover:bg-gray-50 hover:text-foreground"
            >
              Close
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
