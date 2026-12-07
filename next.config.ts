import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// The pages are prerendered, so scripts cannot carry a per-request nonce. Next.js's own
// inline bootstrap scripts are the reason script-src needs 'unsafe-inline'.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  experimental: {
    // Fleet photo uploads go through a Server Action. The default limit is 1 MB.
    serverActions: { bodySizeLimit: "8mb" },
    // Every build starts cold. With the cache Vercel restores between deployments, a build
    // shipped the new Tailwind classes but the previous globals.css (the home page's opening
    // scene had no styles), while a clean build of the same commit was right.
    turbopackFileSystemCacheForBuild: false,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Keep the panel out of search results. Not listed in robots.txt, which would advertise it.
      { source: "/desk/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      // The client portal is linked from the site ("Client login"), so crawlers do find it. It
      // is kept out of search results the same way; blocking it in robots.txt would stop them
      // from ever seeing this header.
      { source: "/client/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};

export default nextConfig;
