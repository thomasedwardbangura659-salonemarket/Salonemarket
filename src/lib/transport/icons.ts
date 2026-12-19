export const CATEGORY_ICON_KEYS = [
  "bikes",
  "kekeh",
  "minibus",
  "taxi",
  "van",
  "lorry",
  "truck",
] as const;

export type CategoryIconKey = (typeof CATEGORY_ICON_KEYS)[number];

/** Stroke-based 24x24 SVG inner markup keyed by the database `icon` column. */
const ICON_MARKUP: Record<CategoryIconKey, string> = {
  bikes:
    '<circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M5.5 17 9.5 9h4l3 8M9.5 9l3 8h6M14.5 6h2M9.5 9 8.5 5h3"/>',
  kekeh:
    '<circle cx="5" cy="17" r="2.5"/><circle cx="12" cy="17" r="2.5"/><path d="M4 14V9l3-3h6l3 5v3M13 6v5h5M17 14h2.5"/>',
  minibus:
    '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M3 10h18M9 4v13M15 4v13"/><circle cx="7" cy="18.5" r="1.5"/><circle cx="17" cy="18.5" r="1.5"/>',
  taxi:
    '<path d="M4 16v-3l2-5h12l2 5v3M6 13h12"/><rect x="9" y="4" width="6" height="3" rx="1"/><circle cx="7" cy="17.5" r="1.5"/><circle cx="17" cy="17.5" r="1.5"/>',
  van: '<path d="M3 16V7h11l5 4v5M3 12h16"/><circle cx="7" cy="17.5" r="1.5"/><circle cx="17" cy="17.5" r="1.5"/>',
  lorry:
    '<path d="M3 16V8h10v8M13 11h4l4 3v2M3 12h10"/><circle cx="7" cy="17.5" r="1.5"/><circle cx="18" cy="17.5" r="1.5"/>',
  truck:
    '<path d="M2 16V7h11v9M13 10h5l3 3v3M2 11h11"/><circle cx="6.5" cy="17.5" r="1.6"/><circle cx="18" cy="17.5" r="1.6"/>',
};

export function normalizeCategoryIcon(icon: string | null | undefined): CategoryIconKey {
  if (typeof icon === "string" && (CATEGORY_ICON_KEYS as readonly string[]).includes(icon)) {
    return icon as CategoryIconKey;
  }
  return "taxi";
}

export function categoryIconMarkup(icon: string | null | undefined): string {
  return ICON_MARKUP[normalizeCategoryIcon(icon)];
}

export function categoryIconSvg(icon: string | null | undefined, colour = "currentColor"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="${colour}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${categoryIconMarkup(icon)}</svg>`;
}

export function safeHexColour(value: string | null | undefined, fallback = "#f97316"): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}
