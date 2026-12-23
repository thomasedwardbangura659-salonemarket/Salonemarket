import Link from "next/link";
import Hero from "@/components/home/Hero";
import CategoryGrid from "@/components/home/CategoryGrid";
import AdvertisementCard from "@/components/advertisements/AdvertisementCard";
import ProductCard from "@/components/products/ProductCard";
import FounderWelcome from "@/components/welcome/FounderWelcome";
import { getPublicAdvertisements } from "@/lib/advertisements-data";
import {
  getHomepageProducts,
  getLocationDirectory,
} from "@/lib/marketplace";
import { getRotationSeed } from "@/lib/rotation-server";
import { getSessionUser } from "@/lib/auth";

const iconProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  viewBox: "0 0 24 24",
};

const quickActions = [
  {
    href: "/products",
    title: "Buy Something",
    description: "See phones, food, clothes, furniture, cars and more for sale near you.",
    className: "border-green-200 bg-green-50 hover:bg-green-100",
  },
  {
    href: "/sell",
    title: "Sell on CITYMarket",
    description: "Sell your own products. Add a picture, a name and a price.",
    className: "border-amber-200 bg-amber-50 hover:bg-amber-100",
  },
  {
    href: "/advertisements/new",
    title: "Post an Advertisement",
    description: "Post a flyer or poster: house for rent, job, event, service or special offer. No seller account needed.",
    className: "border-blue-200 bg-blue-50 hover:bg-blue-100",
  },
  {
    href: "/categories/services",
    title: "Find a Service",
    description: "Find tailors, plumbers, electricians, repairers, cleaners and other skilled workers.",
    className: "border-purple-200 bg-purple-50 hover:bg-purple-100",
  },
];

const steps = [
  {
    title: "Create a Free Account",
    description: "Sign up with your email address in under a minute.",
    icon: (
      <svg {...iconProps} className="h-8 w-8">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M19 8v6" />
        <path d="M22 11h-6" />
      </svg>
    ),
  },
  {
    title: "Post a Product or an Advertisement",
    description: "Add pictures, a short title and your price. Flyers and posters are welcome too.",
    icon: (
      <svg {...iconProps} className="h-8 w-8">
        <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
        <circle cx="12" cy="13" r="3" />
      </svg>
    ),
  },
  {
    title: "Talk and Sell",
    description: "Buyers call or message you. Agree on a price and complete the sale safely.",
    icon: (
      <svg {...iconProps} className="h-8 w-8">
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
      </svg>
    ),
  },
];

export default async function Home() {
  const rotationSeed = await getRotationSeed();
  const [directory, advertisements, featuredProducts, session] = await Promise.all([
    getLocationDirectory(),
    getPublicAdvertisements({ limit: 4, rotationSeed }),
    getHomepageProducts(rotationSeed, 8),
    getSessionUser(),
  ]);
  const startShoppingHref = session.user
    ? "/products"
    : "/login?next=%2Fproducts";
  const districts = directory.districts.map((district) => ({
    slug: district.slug,
    name: district.name,
    localities: district.localities.map((locality) => ({
      slug: locality.slug,
      name: locality.name,
    })),
  }));

  return (
    <>
      <FounderWelcome />
      <Hero districts={districts} />

      <section className="border-y border-border bg-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <h2 className="text-center text-2xl font-bold tracking-tight sm:text-3xl">
            What would you like to do?
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-center text-sm text-muted sm:text-base">
            Choose one of the four buttons below. Each one is free and easy to
            use.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {quickActions.map((action) => (
              <Link
                key={action.href}
                href={action.href}
                className={`flex flex-col rounded-2xl border-2 p-5 transition-colors ${action.className}`}
              >
                <span className="text-lg font-bold text-foreground">
                  {action.title}
                </span>
                <span className="mt-1.5 text-sm leading-relaxed text-foreground/80">
                  {action.description}
                </span>
                <span className="mt-4 text-sm font-bold text-primary-text">
                  Open →
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <CategoryGrid />

      {featuredProducts.length > 0 ? (
        <section className="border-t border-border bg-white">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">
                  Discover on CITYMarket
                </h2>
                <p className="mt-1.5 max-w-xl text-sm text-muted sm:text-base">
                  A rotating mix of products from sellers across Sierra Leone,
                  refreshed regularly so more listings get seen.
                </p>
              </div>
              <Link
                href={startShoppingHref}
                className="inline-flex min-h-11 items-center text-sm font-bold text-primary-text hover:text-primary-text-hover"
              >
                Start Shopping →
              </Link>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
              {featuredProducts.map((product, index) => (
                <ProductCard key={product.slug} product={product} index={index} />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {!advertisements.unavailable && advertisements.items.length > 0 ? (
        <section className="border-t border-border bg-white">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">
                  Advertisements &amp; Flyers
                </h2>
                <p className="mt-1.5 max-w-xl text-sm text-muted sm:text-base">
                  Houses for rent, jobs, services, events and special offers
                  posted by people across Sierra Leone.
                </p>
              </div>
              <Link
                href="/advertisements"
                className="inline-flex min-h-11 items-center text-sm font-bold text-primary-text hover:text-primary-text-hover"
              >
                See all advertisements →
              </Link>
            </div>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {advertisements.items.map((ad) => (
                <AdvertisementCard key={ad.id} ad={ad} compact />
              ))}
            </div>
            <div className="mt-6 text-center">
              <Link
                href="/advertisements/new"
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                + Post an Advertisement
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      <section className="bg-gray-50">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <h2 className="text-center text-2xl font-bold tracking-tight">
            How CTMarket Works
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-center text-muted">
            Buying and selling has never been easier. Three simple steps to get
            started.
          </p>

          <div className="mt-10 grid gap-6 sm:grid-cols-3">
            {steps.map((step, i) => (
              <div
                key={step.title}
                style={{ animationDelay: `${i * 120}ms` }}
                className="animate-rise relative rounded-xl border border-border bg-white p-6 text-center transition-shadow duration-300 hover:shadow-md"
              >
                <span className="absolute -top-3 left-1/2 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full bg-primary text-xs font-bold text-foreground">
                  {i + 1}
                </span>
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-light text-primary-text">
                  {step.icon}
                </span>
                <h3 className="mt-4 text-base font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm text-muted leading-relaxed">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#FDBA74] via-primary to-[#FB923C] px-6 py-12 text-center sm:px-12">
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10" />
          <div className="pointer-events-none absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-white/5" />
          <h2 className="text-2xl font-bold text-foreground sm:text-3xl">
            Ready to Sell Something?
          </h2>
          <p className="relative mx-auto mt-3 max-w-lg text-foreground">
            Reach thousands of buyers across Sierra Leone. Posting a product or
            an advertisement is free.
          </p>
          <div className="relative mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/sell"
              className="inline-flex min-h-12 items-center rounded-xl bg-white px-8 py-3 text-base font-bold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light hover:shadow-md"
            >
              Sell on CITYMarket
            </Link>
            <Link
              href="/advertisements/new"
              className="inline-flex min-h-12 items-center rounded-xl border-2 border-foreground/20 bg-white/15 px-8 py-3 text-base font-bold text-foreground transition-all duration-300 hover:-translate-y-0.5 hover:bg-white/25"
            >
              Post an Advertisement
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}