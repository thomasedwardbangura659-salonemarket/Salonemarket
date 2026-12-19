import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_TRANSPORT_SETTINGS,
  type DistrictOption,
  type TransportCategory,
  type TransportSettings,
} from "./types";

function normalizeSettings(value: unknown): TransportSettings {
  if (!value || typeof value !== "object") return DEFAULT_TRANSPORT_SETTINGS;
  const raw = value as Record<string, unknown>;
  const result = { ...DEFAULT_TRANSPORT_SETTINGS };
  for (const key of Object.keys(result) as (keyof TransportSettings)[]) {
    const candidate = raw[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      result[key] = candidate;
    }
  }
  return result;
}

export async function getTransportSettings(): Promise<TransportSettings> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return DEFAULT_TRANSPORT_SETTINGS;
  const { data, error } = await supabase.rpc("transport_get_settings");
  if (error || !data) return DEFAULT_TRANSPORT_SETTINGS;
  return normalizeSettings(data);
}

export async function getTransportCategories(options?: {
  includeInactive?: boolean;
  supabase?: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
}): Promise<TransportCategory[]> {
  const client = options?.supabase ?? (await createSupabaseServerClient());
  if (!client) return [];
  let query = client
    .from("transport_vehicle_categories")
    .select("id, slug, name, description, icon, colour, seat_capacity, sort_order, is_active")
    .order("sort_order", { ascending: true });
  if (!options?.includeInactive) {
    query = query.eq("is_active", true);
  }
  const { data, error } = await query;
  if (error || !Array.isArray(data)) return [];
  return data as TransportCategory[];
}

export async function getActiveDistricts(): Promise<DistrictOption[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("districts")
    .select("id, slug, name, province, sort_order, is_active")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error || !Array.isArray(data)) return [];
  return (data as unknown as DistrictOption[]).map((district) => ({
    id: district.id,
    slug: district.slug,
    name: district.name,
    province: district.province,
  }));
}

export async function getTransportBootstrap(): Promise<{
  categories: TransportCategory[];
  districts: DistrictOption[];
  settings: TransportSettings;
  migrationReady: boolean;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      categories: [],
      districts: [],
      settings: DEFAULT_TRANSPORT_SETTINGS,
      migrationReady: false,
    };
  }
  const [categories, districts, settings, probe] = await Promise.all([
    getTransportCategories({ supabase }),
    getActiveDistricts(),
    getTransportSettings(),
    supabase.from("transport_vehicle_categories").select("id").limit(1),
  ]);
  const migrationReady = !probe.error;
  return { categories, districts, settings, migrationReady };
}
