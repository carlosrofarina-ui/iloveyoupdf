import { LOCALE_CODES } from "@/i18n/locales";
import { TOOLS } from "@/lib/tools";
import { alternates, siteUrl } from "@/lib/seo";

/** Sitemaps hold at most 50,000 URLs each; past that /sitemap.xml becomes an index. */
export const SITEMAP_LIMIT = 50_000;

/** Public, indexable locale-less paths ("" is the home). */
export const PUBLIC_PATHS = ["", ...TOOLS.map((t) => `/${t.id}`), "/about", "/privacy", "/terms"];

export type Entry = { loc: string; languages: Record<string, string>; priority: number };

export function entries(): Entry[] {
  return PUBLIC_PATHS.flatMap((path) =>
    LOCALE_CODES.map((l) => {
      const { canonical, languages } = alternates(l, path);
      return { loc: canonical, languages, priority: path === "" ? 1 : path.startsWith("/about") || path.startsWith("/privacy") || path.startsWith("/terms") ? 0.3 : 0.8 };
    }),
  );
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function urlset(list: Entry[]): string {
  const urls = list.map((e) => {
    const links = Object.entries(e.languages).map(([h, u]) => `<xhtml:link rel="alternate" hreflang="${esc(h)}" href="${esc(u)}"/>`).join("");
    return `<url><loc>${esc(e.loc)}</loc>${links}<changefreq>weekly</changefreq><priority>${e.priority.toFixed(1)}</priority></url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
}

export function sitemapIndex(count: number, base = siteUrl()): string {
  const items = Array.from({ length: count }, (_, i) => `<sitemap><loc>${esc(`${base}/sitemaps/${i}.xml`)}</loc></sitemap>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join("\n")}\n</sitemapindex>\n`;
}

/** /sitemap.xml: a single urlset, or an index of chunks when there are too many URLs. */
export function rootSitemap(list = entries(), limit = SITEMAP_LIMIT): string {
  return list.length <= limit ? urlset(list) : sitemapIndex(Math.ceil(list.length / limit));
}

export const chunk = (i: number, list = entries(), limit = SITEMAP_LIMIT) => list.slice(i * limit, (i + 1) * limit);
