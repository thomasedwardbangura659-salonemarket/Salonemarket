import Image from "next/image";
import Link from "next/link";

const footerLinks = {
  Marketplace: [
    { label: "Browse Products", href: "/products" },
    { label: "Categories", href: "/categories" },
    { label: "Sell on CITYMarket", href: "/sell" },
    { label: "Featured Ads", href: "/products?featured=true" },
  ],
  Account: [
    { label: "Login", href: "/login" },
    { label: "Register", href: "/register" },
    { label: "My Orders", href: "/account/orders" },
    { label: "My Products", href: "/account/my-listings" },
  ],
  Company: [
    { label: "About Us", href: "/about" },
    { label: "Contact", href: "/contact" },
    { label: "Privacy Policy", href: "/privacy" },
    { label: "Terms & Conditions", href: "/terms" },
  ],
};

export default function Footer() {
  return (
    <footer className="border-t border-border bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          <div className="col-span-2 md:col-span-1">
            <Link href="/" className="inline-flex items-center" aria-label="CTMarket home">
              <Image
                src="/brand/ctmarket-logo.png"
                alt="CTMarket — Buy • Sell • Discover"
                width={1536}
                height={1024}
                sizes="140px"
                className="h-14 w-auto object-contain"
              />
            </Link>
            <p className="mt-3 text-sm text-muted leading-relaxed">
              CTMarket is Sierra Leone&apos;s trusted online marketplace. Buy and sell with
              confidence across Freetown, Bo, Kenema, Makeni and beyond.
            </p>
          </div>

          {Object.entries(footerLinks).map(([title, links]) => (
            <div key={title}>
              <h3 className="text-sm font-semibold text-foreground">{title}</h3>
              <ul className="mt-3 space-y-2">
                {links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="inline-flex min-h-9 items-center text-sm text-muted hover:text-primary-text-hover transition-colors"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-4 border-t border-border pt-6 sm:flex-row">
          <p className="text-sm text-muted">
            &copy; {new Date().getFullYear()} CTMarket. All rights reserved.
          </p>
          <p className="text-sm text-muted">Made with pride in Sierra Leone</p>
        </div>
      </div>
    </footer>
  );
}