export type Province =
  | "Eastern"
  | "Northern"
  | "North West"
  | "Southern"
  | "Western";

export type LocalityKind =
  | "city"
  | "town"
  | "community"
  | "village"
  | "neighbourhood";

export type StaticLocality = {
  slug: string;
  name: string;
  kind: LocalityKind;
  aliases: string[];
};

export type StaticDistrict = {
  slug: string;
  name: string;
  province: Province;
  capital: string;
  sortOrder: number;
  localities: StaticLocality[];
};

type DistrictSeed = {
  slug: string;
  name: string;
  province: Province;
  capital: string;
  towns: string[];
  extraLocalities?: { name: string; kind: LocalityKind; aliases: string[] }[];
};

const localityAliases: Record<string, string[]> = {
  "koidu-town": ["Koidu"],
  kychum: ["Kychom"],
  tawuya: ["Tawaya"],
  kawula: ["Kawulia"],
  mongeri: ["Mongere"],
  tungea: ["Tungeh", "Tungie"],
  bumpe: ["Bumpeh"],
  "mattru-jong": ["Mattru"],
  sandaru: ["Sandar"],
  masam: ["Massam"],
  motuo: ["Kemo Motuo"],
  "sahn-malen": ["Sahn"],
  "musaia-ganya": ["Musaia"],
};

export function slugifyPlace(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizePlaceName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

// District capitals, provinces and towns are based on the Wikipedia district
// pages (16 districts after Falaba and Karene were created in 2017) and the
// chiefdom headquarters list published by sierra-leone.org. Only explicitly
// attested localities are listed; ambiguous or reassigned towns are omitted.
const districtSeeds: DistrictSeed[] = [
  {
    slug: "kailahun",
    name: "Kailahun",
    province: "Eastern",
    capital: "Kailahun",
    towns: [
      "Segbwema",
      "Kailahun",
      "Pendembu",
      "Koindu",
      "Daru",
      "Bunumbu",
      "Baiwala",
      "Dea",
      "Kangama",
      "Buedu",
      "Jojoima",
      "Mobai",
      "Manowa",
      "Sandaru",
      "Bandajuma",
      "Gbeika",
    ],
  },
  {
    slug: "kenema",
    name: "Kenema",
    province: "Eastern",
    capital: "Kenema",
    towns: [
      "Kenema",
      "Tongo",
      "Blama",
      "Yomboma",
      "Boajibu",
      "Ngegbema",
      "Tungea",
      "Barma",
      "Giehun",
      "Gorahun",
      "Hangha",
      "Panguma",
      "Pendemu",
      "Tokpombu",
      "Wuima",
      "Baima",
      "Baoma",
      "Dodo",
      "Faala",
      "Faama",
      "Gbado",
      "Giema",
      "Gaura",
      "Joru",
      "Sembehun",
      "Sundumei",
    ],
  },
  {
    slug: "kono",
    name: "Kono",
    province: "Eastern",
    capital: "Koidu Town",
    towns: [
      "Koidu Town",
      "Motema",
      "Yengema",
      "Tombodu",
      "Yamandu",
      "Jaiama Nimikor",
      "Jaiama Sewafe",
      "Sewafe",
      "Njagbwema",
      "Koardu",
      "Ngandorhun",
      "Yardu",
      "Kangama",
      "Siama",
      "Kamiendor",
      "Njaiama",
      "Kayima",
      "Kainkordu",
      "Bayama",
      "Kondewakor",
      "Foindu",
      "Kaima",
      "Kombayendeh",
      "Ndoyogbo",
      "Nemeseidu",
      "Ngiehun",
      "Peyima",
      "Seidu",
      "Simbakoro",
      "Tefeya",
      "Tomendeh",
      "Quidadu",
      "Chenedu",
      "Faada",
      "Koakor",
    ],
  },
  {
    slug: "bombali",
    name: "Bombali",
    province: "Northern",
    capital: "Makeni",
    towns: [
      "Makeni",
      "Kamabai",
      "Masongbon",
      "Hunduwa",
      "Kamaranka",
      "Kalangba",
      "Mapaki",
      "Binkolo",
      "Karina",
      "Kagber",
      "Kangbori",
      "Lowoma",
      "Tambiama",
      "Masingbi",
      "Moriba",
      "Rokulan",
      "Sanda",
      "Tonko",
      "Gbendembu",
    ],
  },
  {
    slug: "falaba",
    name: "Falaba",
    province: "Northern",
    capital: "Bendugu",
    towns: [
      "Bendugu",
      "Falaba",
      "Dankawalie",
      "Sikunia",
      "Krubola",
      "Musaia Ganya",
      "Mansadu",
      "Nyedu",
      "Kulor-Seradu",
      "Seradu",
      "Morifindugu",
      "Delemandugu",
      "Kabelia",
      "Kamadugu-Yiraia",
      "Folasaba-Kamba",
    ],
  },
  {
    slug: "koinadugu",
    name: "Koinadugu",
    province: "Northern",
    capital: "Kabala",
    towns: [
      "Kabala",
      "Bafodea",
      "Fadugu",
      "Gbawuria",
      "Kondembaia",
      "Yiffin",
      "Yogomaia",
      "Kobaia",
      "Madogbo",
    ],
  },
  {
    slug: "tonkolili",
    name: "Tonkolili",
    province: "Northern",
    capital: "Magburaka",
    towns: [
      "Magburaka",
      "Masingbi",
      "Yele",
      "Mile 91",
      "Bumbuna",
      "Yonibana",
      "Matotoka",
      "Mathora",
      "Magbass",
      "Masanga",
      "Mar",
      "Mabonto",
      "Bendugu",
      "Mamunta",
      "Kasafoni",
      "Mabang",
      "Makali",
      "Rochin",
    ],
  },
  {
    slug: "kambia",
    name: "Kambia",
    province: "North West",
    capital: "Kambia",
    towns: [
      "Kambia",
      "Kukuna",
      "Tawuya",
      "Mambolo",
      "Kawula",
      "Kychum",
      "Madina",
      "Mafaray",
      "Kabaya",
      "Thala",
      "Rokupr",
      "Kasirie",
      "Tombowala",
      "Kamassassa",
      "Yeliboya",
    ],
  },
  {
    slug: "karene",
    name: "Karene",
    province: "North West",
    capital: "Kamakwie",
    towns: [
      "Kamakwie",
      "Gbinti",
      "Batkanu",
      "Foredugu",
      "Kamalo",
      "Sendugu",
      "Mateboi",
      "Fintonia",
    ],
  },
  {
    slug: "port-loko",
    name: "Port Loko",
    province: "North West",
    capital: "Port Loko",
    towns: [
      "Port Loko",
      "Lunsar",
      "Masiaka",
      "Lungi",
      "Pepel",
      "Kasseh",
      "Konaridie",
      "Magbeni",
      "Mahera",
      "Marampa",
      "Masiyila",
      "Semanu",
      "Sawkta",
      "Mange",
      "Petifu",
      "Masimera",
      "Songo",
      "Bamundu",
    ],
  },
  {
    slug: "bo",
    name: "Bo",
    province: "Southern",
    capital: "Bo",
    towns: [
      "Bo",
      "Mongeri",
      "Baoma",
      "Bumpe",
      "Serabu",
      "Sumbuya",
      "Baiima",
      "Tikonko",
      "Gondama",
      "Boama",
      "Bambima",
      "Bandeh",
      "Koribondo",
      "Mamboma",
      "Mange",
      "Momboma",
      "Sembehun",
      "Telu",
      "Tokoronko",
      "Jimmi Bagbo",
      "Mondorkor",
      "Gandohun",
      "Ngelehun",
      "Jimmi",
      "Ngarlu",
      "Gbo",
      "Kakua",
      "Nengbema",
      "Dambala",
      "Gboyama",
    ],
  },
  {
    slug: "bonthe",
    name: "Bonthe",
    province: "Southern",
    capital: "Bonthe",
    towns: [
      "Bonthe",
      "Mattru Jong",
      "Bendu",
      "Madina",
      "Tissana",
      "Gbangbama",
      "Motuo",
      "Benduma",
      "Gbap",
      "Yonni",
      "Tihun",
      "Talia",
    ],
  },
  {
    slug: "moyamba",
    name: "Moyamba",
    province: "Southern",
    capital: "Moyamba",
    towns: [
      "Moyamba",
      "Rotifunk",
      "Shenge",
      "Sembehun",
      "Mano",
      "Gandohun",
      "Senehun",
      "Bauya",
      "Taiama",
      "Njama",
      "Gbangbantoke",
      "Bradford",
      "Bomote",
      "Mokelle",
    ],
  },
  {
    slug: "pujehun",
    name: "Pujehun",
    province: "Southern",
    capital: "Pujehun",
    towns: [
      "Pujehun",
      "Sahn Malen",
      "Zimmi",
      "Jendema",
      "Potoru",
      "Blama",
      "Masam",
      "Gbonjema",
      "Gobaru",
      "Futta",
      "Fairo",
      "Bandajuma",
      "Karlu",
    ],
  },
  {
    slug: "western-rural",
    name: "Western Rural",
    province: "Western",
    capital: "Waterloo",
    towns: [
      "Waterloo",
      "Newton",
      "Benguema",
      "Tombo",
      "Leicester",
      "Regent",
      "Bureh Town",
      "Jui",
      "Grafton",
      "York",
      "Adonkia",
      "Lakka",
      "Tokeh",
      "Kwama",
      "Samuel Town",
      "Kola Town",
      "Joe Town",
      "Charlotte",
      "Sussex",
      "Bathurst",
      "Baw Baw",
      "Dublin",
      "Ricketts",
      "Fogbo",
      "Gloucester",
      "Kent",
      "Kerry Town",
      "Kebbie Town",
      "Tissana",
      "Bathkump",
      "Kossoh Town",
      "Cole Town",
      "Rokel",
      "Rokupa",
      "Russell",
      "Stones Town",
    ],
  },
  {
    slug: "western-urban",
    name: "Western Urban",
    province: "Western",
    capital: "Freetown",
    towns: ["Freetown"],
  },
];

export const staticDistricts: StaticDistrict[] = districtSeeds.map(
  (seed, districtIndex) => {
    const seen = new Set<string>();
    const localities: StaticLocality[] = seed.towns
      .map((town) => {
        const slug = slugifyPlace(town);
        return {
          slug,
          name: town,
          kind: (town === seed.capital ? "city" : "town") as LocalityKind,
          aliases: localityAliases[slug] ?? [],
        };
      })
      .filter((locality) => {
        if (seen.has(locality.slug)) return false;
        seen.add(locality.slug);
        return true;
      });

    return {
      slug: seed.slug,
      name: seed.name,
      province: seed.province,
      capital: seed.capital,
      sortOrder: districtIndex + 1,
      localities,
    };
  }
);

const localityLookup = new Map<
  string,
  {
    districtSlug: string;
    districtName: string;
    localitySlug: string;
    localityName: string;
  }
>();

const districtLookup = new Map<string, StaticDistrict>();

for (const district of staticDistricts) {
  districtLookup.set(normalizePlaceName(district.name), district);
  districtLookup.set(district.slug, district);

  for (const locality of district.localities) {
    const entry = {
      districtSlug: district.slug,
      districtName: district.name,
      localitySlug: locality.slug,
      localityName: locality.name,
    };
    for (const candidate of [locality.name, locality.slug, ...locality.aliases]) {
      const key = normalizePlaceName(candidate);
      if (!localityLookup.has(key)) localityLookup.set(key, entry);
    }
  }
}

export function resolveCityLocation(city: string): {
  districtSlug: string;
  districtName: string;
  localitySlug: string;
  localityName: string;
} | null {
  const key = normalizePlaceName(city);
  const direct = localityLookup.get(key);
  if (direct) return direct;

  const district = districtLookup.get(key);
  if (!district) return null;

  const capital = district.localities.find(
    (locality) => locality.name === district.capital
  );
  if (!capital) return null;

  return {
    districtSlug: district.slug,
    districtName: district.name,
    localitySlug: capital.slug,
    localityName: capital.name,
  };
}
