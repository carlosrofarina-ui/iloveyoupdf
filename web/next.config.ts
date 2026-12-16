import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { securityHeaders } from "./src/lib/security/headers";

const maxMb = Number(process.env.MAX_UPLOAD_MB ?? 100);

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Metadata (title, description, canonical, hreflang) always in <head>, not streamed: every crawler and audit tool sees it
  htmlLimitedBots: /.*/,
  // pdf.js (legacy build) runs in Node for Traduzir PDF: keep it out of the bundle and ship its worker
  // (loaded with webpackIgnore in src/lib/translate/pdf.ts, so its files are traced by hand)
  outputFileTracingIncludes: { "/api/**": ["./node_modules/pdfjs-dist/package.json", "./node_modules/pdfjs-dist/legacy/build/pdf.mjs", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", "./node_modules/@napi-rs/canvas/**", "./node_modules/@napi-rs/canvas-linux-*/**"] },
  // Brand images in public/ are not content-hashed: cache a week, then revalidate in the background
  async headers() {
    return [{
      source: "/:path*",
      headers: securityHeaders(process.env.NODE_ENV !== "production"),
    }, {
      source: "/:file(logo-light|logo-dark|brand-symbol|icon-192|icon-512|icon-maskable-512).:ext(png|webp)",
      headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }],
    }];
  },
  experimental: {
    // allow large multipart uploads through the route handlers
    serverActions: { bodySizeLimit: `${maxMb}mb` },
    middlewareClientMaxBodySize: `${maxMb + 1}mb`,
  },
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
