import type { MetadataRoute } from "next";
import { PRIVATE, siteUrl } from "@/lib/seo";


export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", ...PRIVATE.map((p) => `/*/${p}`)] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
