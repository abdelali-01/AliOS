import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image (Dockerfile): a self-contained server.js with only the
  // files it needs, so the container image stays small.
  output: "standalone",
  // The live-reload demo (npm run demo:dev) builds into its own folder so it
  // can run beside the main dev server.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Dev only: multi-account QA signs in one person per loopback address
  // (cookies are per host, not per port), so dev assets must load there too.
  allowedDevOrigins: ["127.0.0.1", "127.0.0.2", "127.0.0.3", "127.0.0.4"],
  /* config options here */
  experimental: {
    agentFeedback: true,
    // Payment receipts (up to 10 MB) are uploaded through a server action (lib/checkout.ts).
    serverActions: { bodySizeLimit: "11mb" },
  },
  cacheComponents: true,
  serverExternalPackages: ["@electric-sql/pglite"],
  // The embedded database's folders (the demo's data, local receipts) and env
  // files must never ship with a server build (Vercel or Cloudflare).
  outputFileTracingExcludes: { "*": [".data/**", ".data-*/**", ".env*"] },
  // PDF fonts are read from node_modules by path (lib/pdf/theme.ts), which the
  // standalone trace can't see on its own.
  outputFileTracingIncludes: { "*": ["node_modules/@fontsource/*/files/*-latin-*.woff"] },
  partialPrefetching: true,
  // No other site may frame AliOS (clickjacking). Same-origin frames stay
  // allowed for the PDF previews.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          // Browsers ignore this over plain http, so local development is unaffected.
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
  // Time became Focus; deals became leads.
  async redirects() {
    return [
      { source: "/time", destination: "/focus", permanent: true },
      { source: "/deals/:path*", destination: "/leads/:path*", permanent: true },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
