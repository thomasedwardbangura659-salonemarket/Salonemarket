export const ROTATION_SEED_COOKIE = "ctm_rotation_seed";
export const ROTATION_WINDOW_MS = 6 * 60 * 60 * 1000;

const SEED_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function isValidRotationSeed(
  value: string | null | undefined
): value is string {
  return typeof value === "string" && SEED_PATTERN.test(value);
}

export function createRotationSeed(): string {
  return crypto.randomUUID();
}

export function rotationWindow(now = Date.now()): string {
  return `window-${Math.floor(now / ROTATION_WINDOW_MS)}`;
}

export function resolveRotationSeed(value: string | null | undefined): string {
  return isValidRotationSeed(value) ? value : rotationWindow();
}

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function finalize(hash: number): number {
  let value = hash >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x85ebca6b);
  value ^= value >>> 13;
  value = Math.imul(value, 0xc2b2ae35);
  value ^= value >>> 16;
  return value >>> 0;
}

export function rotationScore(
  seed: string,
  collection: string,
  key: string
): number {
  const base = `${seed}\u0000${collection}\u0000${key}`;
  const high = finalize(fnv1a(base)) >>> 5;
  const low = finalize(fnv1a(`${base}\u0001`)) >>> 6;
  return high * 67108864 + low;
}

export type RotationEntry = {
  key: string;
  seller?: string | null;
  featured?: boolean;
};

function compareEntries<T extends RotationEntry>(
  seed: string,
  scope: string,
  a: T,
  b: T
): number {
  const itemDiff =
    rotationScore(seed, `${scope}:item`, a.key) -
    rotationScore(seed, `${scope}:item`, b.key);
  if (itemDiff !== 0) return itemDiff;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

function rotateGroup<T extends RotationEntry>(
  entries: readonly T[],
  seed: string,
  scope: string
): T[] {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const seller = (entry.seller ?? "").trim().toLowerCase();
    const sellerKey = seller || `item:${entry.key}`;
    const group = groups.get(sellerKey);
    if (group) group.push(entry);
    else groups.set(sellerKey, [entry]);
  }

  const sellerOrder = [...groups.keys()].sort((a, b) => {
    const diff =
      rotationScore(seed, `${scope}:seller`, a) -
      rotationScore(seed, `${scope}:seller`, b);
    if (diff !== 0) return diff;
    return a < b ? -1 : a > b ? 1 : 0;
  });

  const orderedGroups = sellerOrder.map((sellerKey) =>
    [...(groups.get(sellerKey) ?? [])].sort((a, b) =>
      compareEntries(seed, scope, a, b)
    )
  );

  const result: T[] = [];
  let round = 0;
  while (result.length < entries.length) {
    let added = false;
    for (const group of orderedGroups) {
      if (round < group.length) {
        result.push(group[round]);
        added = true;
      }
    }
    if (!added) break;
    round += 1;
  }
  return result;
}

export function rotateEntries<T extends RotationEntry>(
  entries: readonly T[],
  options: {
    seed: string;
    collection: string;
    preserveFeatured?: boolean;
  }
): T[] {
  const { seed, collection, preserveFeatured = false } = options;
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const entry of entries) {
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    unique.push(entry);
  }
  if (unique.length <= 1) return unique;

  if (!preserveFeatured) {
    return rotateGroup(unique, seed, collection);
  }

  const featured: T[] = [];
  const standard: T[] = [];
  for (const entry of unique) {
    if (entry.featured) featured.push(entry);
    else standard.push(entry);
  }

  const result: T[] = [];
  if (featured.length > 0) {
    result.push(...rotateGroup(featured, seed, `${collection}:featured`));
  }
  if (standard.length > 0) {
    result.push(...rotateGroup(standard, seed, `${collection}:standard`));
  }
  return result;
}
