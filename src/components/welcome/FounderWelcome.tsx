"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const STORAGE_KEY = "salonemarket:founder-welcome-seen";
const DISPLAY_MS = 7000;
const FADE_MS = 400;

function subscribeToWelcomeFlag(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function readWelcomeFlag() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function getServerWelcomeFlag() {
  return "1";
}

export default function FounderWelcome() {
  const seen = useSyncExternalStore(
    subscribeToWelcomeFlag,
    readWelcomeFlag,
    getServerWelcomeFlag
  );
  const [closed, setClosed] = useState(false);
  const [entered, setEntered] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [progress, setProgress] = useState(false);
  const skipRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number | null>(null);
  const dismissed = useRef(false);

  const open = !closed && (seen !== "1" || leaving);

  const dismiss = useCallback(() => {
    if (dismissed.current) return;
    dismissed.current = true;

    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Storage may be unavailable in private contexts; the overlay still closes.
    }

    setLeaving(true);
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    hideTimer.current = window.setTimeout(
      () => setClosed(true),
      reduceMotion ? 0 : FADE_MS
    );
  }, []);

  useEffect(() => {
    if (!open) return;

    const frame = window.requestAnimationFrame(() => {
      setEntered(true);
      setProgress(true);
    });
    const autoClose = window.setTimeout(dismiss, DISPLAY_MS);
    const activeElement = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        skipRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(autoClose);
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      activeElement?.focus?.();
    };
  }, [open, dismiss]);

  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="founder-welcome-title"
      aria-describedby="founder-welcome-description"
      tabIndex={-1}
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-x-hidden overflow-y-auto bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C] px-4 py-16 outline-none transition-opacity duration-[400ms] ease-out ${
        entered && !leaving ? "opacity-100" : "opacity-0"
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 top-1/4 h-72 w-72 rounded-full bg-white/20"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-20 bottom-1/4 h-80 w-80 rounded-full bg-white/25"
      />

      <button
        ref={skipRef}
        type="button"
        onClick={dismiss}
        className="absolute right-4 top-4 z-10 inline-flex min-h-11 items-center rounded-full border border-foreground/25 bg-white/70 px-5 py-2.5 text-sm font-bold text-foreground backdrop-blur transition-colors hover:bg-white sm:right-6 sm:top-6"
      >
        Skip intro
      </button>

      <div
        className={`relative w-full max-w-lg overflow-hidden rounded-3xl bg-white text-center shadow-2xl transition-all duration-[400ms] ease-out ${
          entered && !leaving
            ? "translate-y-0 scale-100 opacity-100"
            : "translate-y-4 scale-[0.98] opacity-0"
        }`}
      >
        <div className="px-6 pb-8 pt-8 sm:px-10 sm:pt-10">
          <Image
            src="/brand/ctmarket-logo.png"
            alt="CTMarket logo"
            width={1536}
            height={1024}
            priority
            className="mx-auto h-14 w-auto object-contain sm:h-16"
          />

          <div className="mx-auto mt-5 h-24 w-24 rounded-full bg-gradient-to-br from-primary to-primary-dark p-1 shadow-lg sm:h-28 sm:w-28">
            <div className="relative h-full w-full overflow-hidden rounded-full border-4 border-white">
              <Image
                src="/brand/founder-thomas-edward-bangura.jpg"
                alt="Thomas Edward Bangura, Founder of CTMarket"
                width={1024}
                height={1024}
                priority
                sizes="(max-width: 640px) 96px, 112px"
                className="h-full w-full object-cover object-top"
              />
            </div>
          </div>

          <p className="mt-4 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Thomas Edward Bangura
          </p>
          <p className="mt-1 text-sm font-semibold text-primary-text">
            AKA Mr. Spy
          </p>
          <p className="text-sm text-muted">Founder of CTMarket</p>

          <div
            aria-hidden="true"
            className="mx-auto mt-5 h-px w-16 bg-gradient-to-r from-transparent via-primary/40 to-transparent"
          />

          <h2
            id="founder-welcome-title"
            className="mt-5 text-lg font-semibold text-foreground sm:text-xl"
          >
            Welcome to CTMarket
          </h2>
          <p
            id="founder-welcome-description"
            className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted"
          >
            I created CTMarket to make buying, selling and discovering
            products and services easier for everyone in Sierra Leone. Thank you
            for being here.
          </p>
        </div>

        <div aria-hidden="true" className="h-1.5 w-full bg-primary-light">
          <div
            className="h-full rounded-r-full bg-gradient-to-r from-primary to-primary-dark"
            style={{
              width: progress ? "100%" : "0%",
              transition: "width 7000ms linear",
            }}
          />
        </div>
      </div>
    </div>
  );
}
