import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

function supabaseConnectSources(): { http: string; ws: string } {
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:") {
        return { http: url.origin, ws: `wss://${url.host}` };
      }
      if (url.protocol === "http:") {
        return { http: url.origin, ws: `ws://${url.host}` };
      }
    } catch {
      // Fall through to the hosted Supabase wildcard below.
    }
  }
  return { http: "https://*.supabase.co", ws: "wss://*.supabase.co" };
}

const supabase = supabaseConnectSources();

function transportHosts(): { connect: string[]; image: string[] } {
  const connect = new Set<string>([
    "https://api.maptiler.com",
    "https://tiles.openfreemap.org",
    "https://fonts.openmaptiles.org",
    "https://router.project-osrm.org",
    "https://routes.googleapis.com",
    "https://nominatim.openstreetmap.org",
  ]);
  const image = new Set<string>([
    "https://api.maptiler.com",
    "https://tiles.openfreemap.org",
  ]);
  for (const candidate of [
    process.env.NEXT_PUBLIC_MAP_STYLE_URL,
    process.env.TRANSPORT_OSRM_URL,
  ]) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" || url.protocol === "http:") {
        connect.add(url.origin);
        image.add(url.origin);
      }
    } catch {
      // Ignore malformed optional configuration.
    }
  }
  return { connect: [...connect], image: [...image] };
}

const transport = transportHosts();

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase.http} ${transport.image.join(" ")}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabase.http} ${supabase.ws} ${transport.connect.join(" ")}`,
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(), geolocation=(self), payment=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
