import { chunk, urlset } from "@/lib/sitemap";

/** Chunks listed by the sitemap index (only used past 50,000 URLs). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const m = /^(\d+)\.xml$/.exec((await params).id);
  const list = m ? chunk(Number(m[1])) : [];
  if (!list.length) return new Response("Not found", { status: 404 });
  return new Response(urlset(list), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
