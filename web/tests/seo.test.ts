import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { IntlMessageFormat } from "intl-messageformat";
import { TOOLS, GROUPS } from "@/lib/tools";
import { LOCALE_CODES } from "@/i18n/locales";
import { alternates, clip, markNoindex, isIpHost, ldJson, shouldNoindex, siteUrl, toolTitle, DESC_MAX, TITLE_MAX, PRIVATE } from "@/lib/seo";
import { pageMetadata } from "@/lib/meta";
import { entries, rootSitemap, sitemapIndex, urlset, chunk, SITEMAP_LIMIT, PUBLIC_PATHS } from "@/lib/sitemap";
import { mobileApp, organization, toolGraph, website } from "@/lib/structured";
import { related } from "@/lib/related";
import robots from "@/app/robots";
import manifest from "@/app/manifest";

type Tree = { [k: string]: string | Tree };
const read = (f: string) => JSON.parse(readFileSync(f, "utf8")) as Tree;
// tool names live in the base file and in the v2/forms overlays
const toolsOf = (f: string) => (existsSync(f) ? (read(f).tools as Tree | undefined) ?? {} : {});
const msg = (l: string) => ({ ...read(`messages/${l}.json`), ...read(`messages/v2/${l}.json`), tools: { ...toolsOf(`messages/${l}.json`), ...toolsOf(`messages/v2/${l}.json`), ...toolsOf(`messages/forms/${l}.json`), ...toolsOf(`messages/invoice/${l}.json`), ...toolsOf(`messages/danfe/${l}.json`), ...toolsOf(`messages/sanitize/${l}.json`), ...toolsOf(`messages/cad/${l}.json`), ...toolsOf(`messages/clean/${l}.json`), ...toolsOf(`messages/convert/${l}.json`) } }) as Tree;
const seo = (l: string) => read(`messages/seo/${l}.json`).seo as Record<string, string>;
const fmt = (l: string, s: string, v: Record<string, unknown>) => String(new IntlMessageFormat(s, l).format(v));
const toolName = (l: string, id: string) => ((msg(l).tools as Tree)[id] as Tree).name as string;
const toolDesc = (l: string, id: string) => ((msg(l).tools as Tree)[id] as Tree).desc as string;

describe("site url and noindex", () => {
  it("defaults to the official domain and strips trailing slashes", () => {
    expect(siteUrl({})).toBe("https://iloveyoupdf.org");
    expect(siteUrl({ SITE_URL: "https://staging.example.org/" })).toBe("https://staging.example.org");
  });

  it("flags IP hosts only", () => {
    for (const h of ["38.49.216.109:3080", "38.49.216.109", "[::1]:3000", "::1", "127.0.0.1"]) expect(isIpHost(h), h).toBe(true);
    for (const h of ["iloveyoupdf.org", "www.iloveyoupdf.org:443", "localhost:3080", "", null]) expect(isIpHost(h), String(h)).toBe(false);
    expect(shouldNoindex("iloveyoupdf.org", { SEO_NOINDEX: "1" })).toBe(true);
  });

  it("marks responses noindex when served by IP, not on the domain", () => {
    const res = (host: string, extra: Record<string, string> = {}) => markNoindex(new Response("ok"), new Headers({ host, ...extra }), {}).headers.get("x-robots-tag");
    expect(res("38.49.216.109:3080")).toContain("noindex");
    expect(res("iloveyoupdf.org")).toBeNull();
    expect(res("10.0.0.2:3000", { "x-forwarded-host": "iloveyoupdf.org" })).toBeNull();
    expect(markNoindex(new Response(""), new Headers({ host: "iloveyoupdf.org" }), { SEO_NOINDEX: "1" }).headers.get("x-robots-tag")).toContain("noindex");
  });
});

describe("metadata", () => {
  it("canonical + hreflang for all 30 locales and x-default", () => {
    const a = alternates("es", "/merge-pdf");
    expect(a.canonical).toBe("https://iloveyoupdf.org/es/merge-pdf");
    expect(Object.keys(a.languages)).toHaveLength(31);
    expect(a.languages["x-default"]).toBe("https://iloveyoupdf.org/pt-BR/merge-pdf");
    expect(a.languages["zh-TW"]).toBe("https://iloveyoupdf.org/zh-TW/merge-pdf");
  });

  it("clips descriptions at a word boundary", () => {
    const long = "word ".repeat(60);
    expect([...clip(long)].length).toBeLessThanOrEqual(DESC_MAX);
    expect(clip("short")).toBe("short");
  });

  it("pageMetadata builds OG and Twitter cards", () => {
    const m = pageMetadata({ locale: "pt-BR", path: "/merge-pdf", title: "Juntar PDF", description: "d", image: "/merge-pdf/opengraph-image" });
    expect(m.openGraph).toMatchObject({ url: "https://iloveyoupdf.org/pt-BR/merge-pdf", locale: "pt_BR", siteName: "I Love You PDF" });
    expect(m.twitter).toMatchObject({ card: "summary_large_image" });
    expect((m.openGraph!.images as { url: string }[])[0].url).toBe("/pt-BR/merge-pdf/opengraph-image");
  });

  it.each(LOCALE_CODES)("%s: every tool title ≤ 60 with the brand, description ≤ 155", (l) => {
    const s = seo(l);
    for (const t of TOOLS) {
      const name = toolName(l, t.id) ?? toolName("en", t.id);
      const title = toolTitle(name, fmt(l, s.tagline, { name }));
      expect([...title].length, `${l} ${t.id} ${title}`).toBeLessThanOrEqual(TITLE_MAX);
      expect(title, `${l} ${t.id}`).toContain(name);
      expect(title, `${l} ${t.id}`).toContain("iloveyoupdf");
      const m = pageMetadata({ locale: l, path: `/${t.id}`, title, description: `${toolDesc(l, t.id) ?? toolDesc("en", t.id)} ${s.descSuffix}` });
      expect([...String(m.description)].length).toBeLessThanOrEqual(DESC_MAX);
    }
    const meta = msg(l).meta as Record<string, string>;
    const headline = (read(`messages/${l}.json`).home as Tree).headline;
    expect(meta.title).toBe(`I Love You PDF - ${headline}`);
    if (l === "pt-BR") expect(meta.title).toBe("I Love You PDF - Ferramentas de PDF online");
    expect(website(l, meta.description)).toMatchObject({ name: "I Love You PDF", url: alternates(l).canonical, description: meta.description });
    expect([...meta.title].length).toBeLessThanOrEqual(TITLE_MAX);
    expect([...meta.description].length).toBeLessThanOrEqual(DESC_MAX);
  });

  it.each(LOCALE_CODES)("%s: seo strings keep their placeholders", (l) => {
    const en = seo("en"), own = seo(l);
    expect(Object.keys(own).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(en)) for (const p of v.match(/\{\w+\}/g) ?? []) expect(own[k], `${l}.${k}`).toContain(p);
  });
});

describe("sitemap and robots", () => {
  it("lists every tool × locale with hreflang alternates", () => {
    const list = entries();
    expect(list).toHaveLength(PUBLIC_PATHS.length * 30);
    expect(list.length).toBeGreaterThanOrEqual((TOOLS.length + 1) * 30);
    const xml = urlset(list);
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9" xmlns:xhtml="http:\/\/www.w3.org\/1999\/xhtml">/);
    expect(xml).toContain("<loc>https://iloveyoupdf.org/ja/compress-pdf</loc>");
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://iloveyoupdf.org/pt-BR/compress-pdf"/>');
    expect(xml.match(/<url>/g)).toHaveLength(list.length);
    expect(xml).not.toMatch(/\/(login|files|sign-requests|api)\b/);
    // well-formed: as many opening as closing tags
    expect(xml.match(/<url>/g)!.length).toBe(xml.match(/<\/url>/g)!.length);
  });

  it("stays a single urlset under 50k URLs and becomes an index past it", () => {
    expect(rootSitemap()).toContain("<urlset");
    const first = entries()[0];
    const many = Array.from({ length: SITEMAP_LIMIT + 1 }, () => first);
    const idx = rootSitemap(many);
    expect(idx).toContain("<sitemapindex");
    expect(idx).toContain("<loc>https://iloveyoupdf.org/sitemaps/1.xml</loc>");
    expect(sitemapIndex(2).match(/<sitemap>/g)).toHaveLength(2);
    expect(chunk(1, many)).toHaveLength(1);
  });

  it("robots blocks private areas, keeps tools crawlable and points to the sitemap", () => {
    const r = robots();
    const rule = (Array.isArray(r.rules) ? r.rules[0] : r.rules)!;
    const dis = rule.disallow as string[];
    for (const p of ["/api/", "/*/files", "/*/sign-requests", "/*/s/", "/*/login", "/*/register"]) expect(dis).toContain(p);
    expect(r.sitemap).toBe("https://iloveyoupdf.org/sitemap.xml");
    // robots rules are prefixes (with * wildcards): no tool page may be caught by one
    const toRe = (p: string) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}`);
    for (const t of TOOLS) for (const p of dis) expect(toRe(p).test(`/pt-BR/${t.id}`), `${p} blocks ${t.id}`).toBe(false);
    expect(PRIVATE.every((p) => dis.includes(`/*/${p}`))).toBe(true);
  });

  it("manifest is complete", () => {
    const m = manifest();
    expect(m).toMatchObject({ name: expect.any(String), short_name: "I Love You PDF", start_url: "/", display: "standalone", theme_color: "#FF2D46" });
    expect(m.icons!.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(m.icons!.some((i) => i.purpose === "maskable")).toBe(true);
  });
});

describe("structured data", () => {
  const graph = toolGraph({
    locale: "en", id: "merge-pdf", name: "Merge PDF", description: "Combine PDFs.", category: "Organize", home: "Home",
    steps: [1, 2, 3].map((i) => ({ name: `s${i}`, text: `t${i}` })), faq: [1, 2, 3, 4].map((i) => ({ q: `q${i}?`, a: `a${i}` })),
  });

  it("emits WebApplication, HowTo, FAQPage and BreadcrumbList for a tool", () => {
    expect(graph.map((g) => g["@type"])).toEqual(["WebApplication", "HowTo", "FAQPage", "BreadcrumbList"]);
    for (const g of graph) expect(g["@context"]).toBe("https://schema.org");
    const [app, how, faq, crumbs] = graph as unknown as Record<string, unknown>[];
    expect(app).toMatchObject({ url: "https://iloveyoupdf.org/en/merge-pdf", isAccessibleForFree: true, offers: { price: "0" } });
    expect((how.step as unknown[]).length).toBe(3);
    const qs = faq.mainEntity as { "@type": string; acceptedAnswer: { "@type": string; text: string } }[];
    expect(qs.length).toBeGreaterThanOrEqual(3);
    expect(qs.length).toBeLessThanOrEqual(5);
    expect(qs.every((q) => q["@type"] === "Question" && q.acceptedAnswer["@type"] === "Answer" && q.acceptedAnswer.text)).toBe(true);
    expect((crumbs.itemListElement as { position: number }[]).map((c) => c.position)).toEqual([1, 2, 3]);
  });

  it("home graph: Organization, WebSite with SearchAction, MobileApplication", () => {
    expect(organization()).toMatchObject({ "@type": "Organization", url: "https://iloveyoupdf.org/" });
    const w = website("pt-BR", "x") as unknown as { potentialAction: { "@type": string; target: { urlTemplate: string }; "query-input": string } };
    expect(w.potentialAction["@type"]).toBe("SearchAction");
    expect(w.potentialAction.target.urlTemplate).toContain("{search_term_string}");
    expect(w.potentialAction["query-input"]).toBe("required name=search_term_string");
    expect(mobileApp("d", "https://x/app.apk")).toMatchObject({ "@type": "MobileApplication", operatingSystem: "Android", downloadUrl: "https://x/app.apk" });
  });

  it("JSON-LD is valid JSON that cannot break out of its script tag", () => {
    const s = ldJson({ name: "</script><script>alert(1)</script>" });
    expect(s).not.toContain("</script");
    expect(JSON.parse(s).name).toBe("</script><script>alert(1)</script>");
    for (const g of graph) expect(() => JSON.parse(ldJson(g))).not.toThrow();
  });
});

describe("related tools", () => {
  it.each(TOOLS.map((t) => t.id))("%s links to 6 other tools, same group first", (id) => {
    const tool = TOOLS.find((t) => t.id === id)!;
    const r = related(tool);
    expect(r).toHaveLength(6);
    expect(r.map((x) => x.id)).not.toContain(id);
    expect(GROUPS).toContain(r[0].group);
  });
});
