"use client";

import { useTransportMap } from "./map-context";

const buttonClass =
  "flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-white text-foreground shadow-sm transition-colors hover:border-primary/50 hover:text-primary-text disabled:opacity-50";

export default function MapControls({
  onRecenter,
  onLocate,
  locateLabel = "Show my location",
  locateBusy = false,
  className = "absolute right-3 top-3",
}: {
  onRecenter?: () => void;
  onLocate?: () => void;
  locateLabel?: string;
  locateBusy?: boolean;
  className?: string;
}) {
  const api = useTransportMap();

  return (
    <div className={`z-10 flex flex-col gap-2 ${className}`}>
      {onLocate ? (
        <button
          type="button"
          onClick={onLocate}
          disabled={locateBusy}
          aria-label={locateLabel}
          title={locateLabel}
          className={buttonClass}
        >
          {locateBusy ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
              <circle cx="12" cy="12" r="3.5" />
              <path strokeLinecap="round" d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" />
            </svg>
          )}
        </button>
      ) : null}
      {onRecenter ? (
        <button
          type="button"
          onClick={onRecenter}
          aria-label="Recentre map on trip"
          title="Recentre map"
          className={buttonClass}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
            <circle cx="12" cy="12" r="2" />
          </svg>
        </button>
      ) : null}
      <button type="button" onClick={api.zoomIn} aria-label="Zoom in" title="Zoom in" className={buttonClass}>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path strokeLinecap="round" d="M12 5v14M5 12h14" />
        </svg>
      </button>
      <button type="button" onClick={api.zoomOut} aria-label="Zoom out" title="Zoom out" className={buttonClass}>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path strokeLinecap="round" d="M5 12h14" />
        </svg>
      </button>
    </div>
  );
}
