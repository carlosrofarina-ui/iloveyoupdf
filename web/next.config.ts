import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const maxMb = Number(process.env.MAX_UPLOAD_MB ?? 100);

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    // allow large multipart uploads through the route handlers
    serverActions: { bodySizeLimit: `${maxMb}mb` },
    middlewareClientMaxBodySize: `${maxMb + 1}mb`,
  },
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
