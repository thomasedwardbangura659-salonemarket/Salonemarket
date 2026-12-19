const DEFAULT_MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export type MapStyleConfig = {
  styleUrl: string;
  provider: "maptiler" | "custom" | "openfreemap";
  attribution: string;
};

export function getMapStyleConfig(): MapStyleConfig {
  const maptilerKey = process.env.NEXT_PUBLIC_MAPTILER_KEY?.trim();
  if (maptilerKey) {
    return {
      styleUrl: `https://api.maptiler.com/maps/streets-v2/style.json?key=${encodeURIComponent(maptilerKey)}`,
      provider: "maptiler",
      attribution: "© MapTiler © OpenStreetMap contributors",
    };
  }
  const custom = process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim();
  if (custom) {
    return {
      styleUrl: custom,
      provider: "custom",
      attribution: "© OpenStreetMap contributors",
    };
  }
  return {
    styleUrl: DEFAULT_MAP_STYLE_URL,
    provider: "openfreemap",
    attribution: "© OpenFreeMap © OpenStreetMap contributors",
  };
}

/** Map/geocoding hosts the browser is allowed to contact (used by CSP in next.config.ts). */
export const MAP_CONNECT_ORIGINS = [
  "https://api.maptiler.com",
  "https://tiles.openfreemap.org",
  "https://nominatim.openstreetmap.org",
];

export const MAP_IMAGE_ORIGINS = [
  "https://api.maptiler.com",
  "https://tiles.openfreemap.org",
];

export function originFromUrl(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
  } catch {
    // ignore
  }
  return null;
}
