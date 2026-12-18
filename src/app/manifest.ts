import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CTMarket — Buy & Sell in Sierra Leone",
    short_name: "CTMarket",
    description:
      "CTMarket is Sierra Leone's online marketplace. Buy and sell electronics, vehicles, property, fashion and more across Freetown, Bo, Kenema and beyond.",
    start_url: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#F97316",
    icons: [
      {
        src: "/brand/ctmarket-icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/ctmarket-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/ctmarket-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
