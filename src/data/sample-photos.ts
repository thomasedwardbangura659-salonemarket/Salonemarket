// Local, optimized photography for category tiles and sample products.
// Files are generated/owned assets in public/catalog and served via next/image.

export const CATEGORY_PHOTOS: Record<string, string> = {
  "food-groceries": "/catalog/categories/food-groceries.webp",
  fashion: "/catalog/categories/fashion.webp",
  electronics: "/catalog/categories/electronics.webp",
  "phones-accessories": "/catalog/categories/phones-accessories.webp",
  vehicles: "/catalog/categories/vehicles.webp",
  property: "/catalog/categories/property.webp",
  agriculture: "/catalog/categories/agriculture.webp",
  "home-garden": "/catalog/categories/home-garden.webp",
  "beauty-personal-care": "/catalog/categories/beauty-personal-care.webp",
  "health-medical": "/catalog/categories/health-medical.webp",
  "building-construction": "/catalog/categories/building-construction.webp",
  "education-school": "/catalog/categories/education-school.webp",
  "sports-recreation": "/catalog/categories/sports-recreation.webp",
  "business-equipment": "/catalog/categories/business-equipment.webp",
  services: "/catalog/categories/services.webp",
  other: "/catalog/categories/other.webp",
  jobs: "/catalog/categories/jobs.webp",
};

export function categoryPhoto(slug: string): string | null {
  return CATEGORY_PHOTOS[slug] ?? null;
}

const SAMPLE_PRODUCT_PHOTO_SLUGS = new Set([
  "iphone-13-128gb",
  "dell-latitude-7420",
  "samsung-galaxy-a54",
  "toyota-corolla-2012",
  "toyota-hilux-2015",
  "bajaj-boxer-150",
  "three-bedroom-house-bo",
  "two-bedroom-apartment-freetown",
  "land-plot-waterloo",
  "ankara-dress",
  "nike-air-force-1",
  "lg-double-door-fridge",
  "three-seater-fabric-sofa",
  "solar-home-kit-300w",
  "generator-repair-service",
  "custom-tailoring-service",
  "local-rice-50kg",
  "cocoa-beans-50kg",
  "cassava-flour-50kg",
  "freelance-graphic-designer",
  "sales-assistant-freetown",
]);

export function sampleProductPhoto(slug: string): string | null {
  if (!SAMPLE_PRODUCT_PHOTO_SLUGS.has(slug)) return null;
  return `/catalog/products/${slug}.webp`;
}
