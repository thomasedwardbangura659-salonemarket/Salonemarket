"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { toggleFavouriteAction } from "@/app/account/favourites/actions";

type Notice = {
  tone: "success" | "error";
  text: string;
  href?: string;
  hrefLabel?: string;
};

type FavouritesContextValue = {
  authenticated: boolean;
  ids: ReadonlySet<string>;
  pendingIds: ReadonlySet<string>;
  notice: Notice | null;
  dismissNotice: () => void;
  toggle: (
    listingId: string,
    productName: string,
    returnPath?: string
  ) => Promise<void>;
};

const FavouritesContext = createContext<FavouritesContextValue | null>(null);

const EMPTY_OVERRIDES: Map<string, boolean> = new Map();

export default function FavouritesProvider({
  authenticated,
  initialListingIds,
  children,
}: {
  authenticated: boolean;
  initialListingIds: string[];
  children: ReactNode;
}) {
  // Overrides only apply while the server snapshot is the same array instance.
  // Once the server sends a fresh favourites list, the snapshot is the truth.
  const [overridesState, setOverridesState] = useState<{
    base: string[];
    map: Map<string, boolean>;
  }>(() => ({ base: initialListingIds, map: new Map() }));
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState<Notice | null>(null);

  const ids = useMemo(() => {
    const next = new Set(initialListingIds);
    const overrides =
      overridesState.base === initialListingIds
        ? overridesState.map
        : EMPTY_OVERRIDES;
    for (const [id, saved] of overrides) {
      if (saved) next.add(id);
      else next.delete(id);
    }
    return next;
  }, [initialListingIds, overridesState]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const dismissNotice = useCallback(() => setNotice(null), []);

  const toggle = useCallback(
    async (listingId: string, productName: string, returnPath?: string) => {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.add(listingId);
        return next;
      });
      setNotice(null);

      let result: Awaited<ReturnType<typeof toggleFavouriteAction>> | null =
        null;
      try {
        result = await toggleFavouriteAction(listingId);
      } catch {
        result = null;
      }

      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(listingId);
        return next;
      });

      if (!result || !result.ok) {
        const failure = result && !result.ok ? result : null;
        const needsPolicies =
          failure?.code === "unauthenticated" &&
          /accept/i.test(failure.message);
        const safeReturn =
          returnPath &&
          returnPath.startsWith("/") &&
          !returnPath.startsWith("//")
            ? returnPath
            : "/account/favourites";
        setNotice({
          tone: "error",
          text: failure
            ? failure.message
            : "Favourites are not available right now. Please try again later.",
          href: needsPolicies
            ? `/accept-policies?next=${encodeURIComponent(safeReturn)}`
            : undefined,
          hrefLabel: needsPolicies ? "Accept policies" : undefined,
        });
        return;
      }

      const favourited = result.favourited;
      setOverridesState((prev) => {
        const map = new Map(
          prev.base === initialListingIds ? prev.map : EMPTY_OVERRIDES
        );
        map.set(listingId, favourited);
        return { base: initialListingIds, map };
      });
      setNotice(
        favourited
          ? {
              tone: "success",
              text: `${productName} saved to your favourites.`,
              href: "/account/favourites",
              hrefLabel: "View favourites",
            }
          : {
              tone: "success",
              text: `${productName} removed from your favourites.`,
            }
      );
    },
    [initialListingIds]
  );

  const value = useMemo<FavouritesContextValue>(
    () => ({
      authenticated,
      ids,
      pendingIds,
      notice,
      dismissNotice,
      toggle,
    }),
    [authenticated, ids, pendingIds, notice, dismissNotice, toggle]
  );

  return (
    <FavouritesContext.Provider value={value}>
      {children}
      {notice ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4"
        >
          <div
            className={`pointer-events-auto flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
              notice.tone === "error"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-green-200 bg-white text-foreground"
            }`}
          >
            <span className="min-w-0 break-words">{notice.text}</span>
            {notice.href ? (
              <Link
                href={notice.href}
                onClick={dismissNotice}
                className="inline-flex min-h-11 shrink-0 items-center font-semibold text-primary-text underline-offset-2 hover:underline"
              >
                {notice.hrefLabel ?? "Open"}
              </Link>
            ) : null}
            <button
              type="button"
              onClick={dismissNotice}
              className="inline-flex min-h-11 shrink-0 items-center px-1 text-xs font-semibold text-muted hover:text-foreground"
            >
              Close
            </button>
          </div>
        </div>
      ) : null}
    </FavouritesContext.Provider>
  );
}

export function useFavourites(): FavouritesContextValue {
  const context = useContext(FavouritesContext);
  if (!context) {
    throw new Error("useFavourites must be used within FavouritesProvider");
  }
  return context;
}
