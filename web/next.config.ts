import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const maxMb = Number(process.env.MAX_UPLOAD_MB ?? 100);

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Metadata (title, description, canonical, hreflang) always in <head>, not streamed: every crawler and audit tool sees it
  htmlLimitedBots: /.*/,
  // pdf.js (legacy build) runs in Node for Traduzir PDF: keep it out of the bundle and ship its worker
  // (loaded with webpackIgnore in src/lib/translate/pdf.ts, so its files are traced by hand)
  outputFileTracingIncludes: { "/api/**": ["./node_modules/pdfjs-dist/package.json", "./node_modules/pdfjs-dist/legacy/build/pdf.mjs", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", "./node_modules/@napi-rs/canvas/**", "./node_modules/@napi-rs/canvas-linux-*/**"] },
  experimental: {
    // allow large multipart uploads through the route handlers
    serverActions: { bodySizeLimit: `${maxMb}mb` },
    middlewareClientMaxBodySize: `${maxMb + 1}mb`,
  },
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
