import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ProductCard from "@/components/products/ProductCard";
import ProductGallery from "@/components/products/ProductGallery";
import ProductImage from "@/components/products/ProductImage";
import AddToCartButton from "@/components/products/AddToCartButton";
import FavouriteButton from "@/components/products/FavouriteButton";
import StartShoppingLink from "@/components/products/StartShoppingLink";
import {
  conditionLabel,
  formatDate,
  formatPrice,
  productLocation,
} from "@/data/catalog";
import {
  findCategoryBySlug,
  getDiscoverableProductBySlug,
  getPublicCategories,
  getRelatedProducts,
} from "@/lib/marketplace";
import { getRotationSeed } from "@/lib/rotation-server";
import { readBuyerIntent } from "@/lib/auth-return";

type ProductPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getDiscoverableProductBySlug(slug);
  if (!product) return { title: "Listing not found - CTMarket" };
  return {
    title: `${product.name} - CTMarket`,
    description: product.description,
  };
}

export default async function ProductPage({
  params,
  searchParams,
}: ProductPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const resumeIntent = readBuyerIntent(query.intent);
  const [product, categories, rotationSeed] = await Promise.all([
    getDiscoverableProductBySlug(slug),
    getPublicCategories(),
    getRotationSeed(),
  ]);
  if (!product) notFound();

  const category = findCategoryBySlug(categories, product.category);
  const categoryLabel =
    category?.name ?? product.categoryLabel ?? product.category;
  const related = await getRelatedProducts(product, rotationSeed);
  const isSample = product.sample !== false;
  const photos = product.photoUrls ?? [];
  const hasPhotos = photos.length > 0;
  const stock = product.stockQuantity ?? 0;
  const canOrder = !isSample && Boolean(product.listingId);

  return (
    <div className="bg-white">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-xs text-muted">
          <Link href="/" className="hover:text-primary-text-hover">
            Home
          </Link>
          <span className="mx-2">/</span>
          <Link href="/products" className="hover:text-primary-text-hover">
            Browse
          </Link>
          <span className="mx-2">/</span>
          <Link
            href={`/categories/${product.category}`}
            className="hover:text-primary-text-hover"
          >
            {categoryLabel}
          </Link>
          <span className="mx-2">/</span>
          <span className="text-foreground">{product.name}</span>
        </nav>

        <div className="mt-6 grid gap-8 lg:grid-cols-2 lg:gap-12">
          <div>
            {hasPhotos ? (
              <>
                <div className="relative">
                  <ProductGallery photos={photos} alt={product.name} />
                  <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-primary-text shadow-sm backdrop-blur">
                    {isSample ? "Sample listing" : "Live listing"}
                  </span>
                </div>
                <p className="mt-3 text-xs text-muted">
                  {isSample
                    ? "Illustrative sample photograph. This is demonstration data, not a real sale."
                    : "Photos uploaded by the seller."}
                </p>
              </>
            ) : (
              <>
                <div className="relative overflow-hidden rounded-2xl border border-border bg-primary-light/40">
                  <ProductImage
                    kind={product.image}
                    category={product.category}
                    label={product.name}
                    seed={product.slug}
                    accent={product.accent}
                    className="aspect-[4/3] w-full"
                  />
                  <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-primary-text shadow-sm backdrop-blur">
                    {isSample ? "Sample listing" : "Live listing"}
                  </span>
                </div>
                <p className="mt-3 text-xs text-muted">
                  {isSample
                    ? "Illustrative sample image. This is demonstration data, not a real sale."
                    : "No photos uploaded yet. An illustration is shown instead."}
                </p>
              </>
            )}
          </div>

          <div>
            <Link
              href={`/categories/${product.category}`}
              className="inline-block rounded-full bg-primary-light px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary-text transition-colors hover:bg-primary-hover hover:text-foreground"
            >
              {categoryLabel}
              {product.subcategoryLabel ? ` · ${product.subcategoryLabel}` : ""}
            </Link>
            <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
              {product.name}
            </h1>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-primary-text">
                {formatPrice(product.price)}
              </span>
              {product.priceUnit ? (
                <span className="text-sm font-medium text-muted">
                  {product.priceUnit}
                </span>
              ) : null}
            </div>

            <dl className="mt-6 grid grid-cols-2 gap-4 rounded-xl border border-border bg-gray-50 p-4 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Location
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {productLocation(product)}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Condition
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {conditionLabel(product.condition)}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Posted
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {formatDate(product.postedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Seller type
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {product.seller.type}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Availability
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {isSample
                    ? "Sample listing - not for sale"
                    : stock > 0
                      ? `In stock (${stock} available)`
                      : "Out of stock"}
                </dd>
              </div>
            </dl>

            <div className="mt-4 rounded-xl border border-border bg-white p-4">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-light text-sm font-bold text-primary-text">
                  {product.seller.name
                    .split(" ")
                    .slice(0, 2)
                    .map((part) => part[0])
                    .join("")}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {product.seller.name}
                  </p>
                  {product.seller.rating !== null ? (
                    <p className="flex items-center gap-1 text-xs text-muted">
                      <svg
                        className="h-3.5 w-3.5 text-amber-500"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                        aria-hidden="true"
                      >
                        <path d="M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L1.5 7.7l5.9-.9z" />
                      </svg>
                      {product.seller.rating.toFixed(1)} seller rating
                    </p>
                  ) : (
                    <p className="text-xs text-muted">
                      Seller rating not available yet
                    </p>
                  )}
                  <dl className="mt-2 grid gap-1 text-xs text-muted sm:grid-cols-2">
                    <div>
                      <dt className="inline">Seller type: </dt>
                      <dd className="inline font-medium text-foreground">
                        {product.seller.type}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline">Location: </dt>
                      <dd className="inline font-medium text-foreground">
                        {productLocation(product)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
              <p className="mt-3 border-t border-border pt-3 text-xs leading-relaxed text-muted">
                {canOrder
                  ? "Contact details: use Contact Seller on WhatsApp in the purchase panel below. The seller's verified WhatsApp number is shown only to signed-in buyers."
                  : "Contact details: not available for sample listings. Only approved live listings can be ordered or contacted."}
              </p>
            </div>

            <div className="mt-6">
              {canOrder && product.listingId ? (
                <AddToCartButton
                  listingId={product.listingId}
                  slug={product.slug}
                  title={product.name}
                  price={product.price}
                  photoUrl={photos[0] ?? null}
                  sellerName={product.seller.name}
                  sellerId={product.sellerId}
                  stock={stock}
                  resumeIntent={resumeIntent}
                />
              ) : (
                <div className="space-y-3">
                  {isSample ? (
                    <div className="rounded-xl border border-border bg-gray-50 p-4">
                      <button
                        type="button"
                        disabled
                        className="inline-flex min-h-12 w-full cursor-not-allowed items-center justify-center rounded-xl bg-gray-200 px-6 py-3 text-center text-base font-semibold text-gray-500 sm:w-auto"
                      >
                        WhatsApp chat unavailable for sample listings
                      </button>
                      <p className="mt-2 text-sm leading-relaxed text-muted">
                        Sample listings have no verified seller contact details.
                        Browse approved live listings to chat with a seller.
                      </p>
                    </div>
                  ) : null}
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <StartShoppingLink
                      nextPath="/products"
                      className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-center text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
                      label="Start Shopping"
                    />
                    <Link
                      href="/categories"
                      className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-6 py-3 text-center text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                    >
                      Browse categories
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {product.listingId ? (
              <div className="mt-3">
                <FavouriteButton
                  listingId={product.listingId}
                  productName={product.name}
                  productSlug={product.slug}
                  variant="detail"
                  resumeIntent={resumeIntent}
                />
              </div>
            ) : null}

            <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-800">
              {isSample
                ? "Sample product - for preview only and cannot be ordered. Products from approved sellers can be ordered here and tracked in your account."
                : "Order through CTMarket checkout and track progress in your account. Online payment is not available yet - pay the seller directly when you receive the item."}
            </p>
          </div>
        </div>

        <section className="mt-12 grid gap-8 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h2 className="text-xl font-bold tracking-tight">Description</h2>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted">
              {product.description}
            </p>

            <h2 className="mt-8 text-xl font-bold tracking-tight">
              Specifications
            </h2>
            <dl className="mt-3 grid gap-3 rounded-xl border border-border bg-white p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Condition
                </dt>
                <dd className="mt-0.5 font-medium">
                  {conditionLabel(product.condition)}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Category
                </dt>
                <dd className="mt-0.5 font-medium">
                  {categoryLabel}
                  {product.subcategoryLabel
                    ? ` · ${product.subcategoryLabel}`
                    : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Location
                </dt>
                <dd className="mt-0.5 font-medium">
                  {productLocation(product)}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Seller type
                </dt>
                <dd className="mt-0.5 font-medium">{product.seller.type}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Price
                </dt>
                <dd className="mt-0.5 font-medium">
                  {formatPrice(product.price)}
                  {product.priceUnit ? ` ${product.priceUnit}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">
                  Availability
                </dt>
                <dd className="mt-0.5 font-medium">
                  {isSample
                    ? "Sample listing - not for sale"
                    : stock > 0
                      ? `In stock (${stock} available)`
                      : "Out of stock"}
                </dd>
              </div>
            </dl>

            {product.features.length > 0 ? (
              <>
                <h2 className="mt-8 text-xl font-bold tracking-tight">
                  Key details
                </h2>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {product.features.map((feature) => (
                    <li
                      key={feature}
                      className="flex items-start gap-2 rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm text-foreground"
                    >
                      <svg
                        className="mt-0.5 h-4 w-4 shrink-0 text-primary-text"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2.2}
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                      {feature}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>

          <aside className="rounded-xl border border-border bg-gray-50 p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
              Safety tips
            </h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted">
              <li>Meet in a public place during daylight.</li>
              <li>Inspect the item before paying.</li>
              <li>Never send money before seeing the item.</li>
              <li>Report suspicious listings to CTMarket.</li>
            </ul>
            <p className="mt-4 border-t border-border pt-3 text-xs text-muted">
              These are general safety tips, not legal advice.
            </p>
          </aside>
        </section>

        {related.length > 0 ? (
          <section className="mt-12 border-t border-border pt-10">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold tracking-tight">
                More in {categoryLabel}
              </h2>
              <Link
                href={`/categories/${product.category}`}
                className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text transition-colors hover:text-primary-text-hover"
              >
                View all →
              </Link>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
              {related.map((item, index) => (
                <ProductCard key={item.slug} product={item} index={index} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
