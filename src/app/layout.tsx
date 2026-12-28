import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import CartProvider from "@/components/cart/CartProvider";
import FavouritesProvider from "@/components/products/FavouritesProvider";
import PolicyGate from "@/components/policy/PolicyGate";
import SupportAnnouncement from "@/components/support/SupportAnnouncement";
import ReadAloud from "@/components/accessibility/ReadAloud";
import BackButton from "@/components/accessibility/BackButton";
import PreferenceSync from "@/components/accessibility/PreferenceSync";
import { getPolicyAcceptanceState } from "@/lib/policy-acceptance";
import { getSessionFavourites } from "@/lib/favourites";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://ctmarket.vercel.app";

const siteDescription =
  "CTMarket is Sierra Leone's online marketplace. Buy and sell electronics, vehicles, property, fashion and more across Freetown, Bo, Kenema and beyond.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "CTMarket",
  title: "CTMarket — Buy & Sell in Sierra Leone",
  description: siteDescription,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: [{ url: "/apple-icon.png", type: "image/png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    siteName: "CTMarket",
    title: "CTMarket — Buy & Sell in Sierra Leone",
    description: siteDescription,
    url: "/",
    images: [
      {
        url: "/brand/ctmarket-og.png",
        width: 1200,
        height: 630,
        alt: "CTMarket — Buy • Sell • Discover",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "CTMarket — Buy & Sell in Sierra Leone",
    description: siteDescription,
    images: ["/brand/ctmarket-og.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#F97316",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [favourites, policyState] = await Promise.all([
    getSessionFavourites(),
    getPolicyAcceptanceState(),
  ]);

  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <CartProvider authenticated={favourites.authenticated}>
          <FavouritesProvider
            authenticated={favourites.authenticated}
            initialListingIds={favourites.listingIds}
          >
            <PolicyGate state={policyState}>
              <Header />
              <main className="flex-1">{children}</main>
              <Footer />
              <SupportAnnouncement authenticated={favourites.authenticated} />
              <PreferenceSync />
              <ReadAloud />
              <BackButton />
            </PolicyGate>
          </FavouritesProvider>
        </CartProvider>
      </body>
    </html>
  );
}