import { fail, maxUploadBytes } from "@/lib/proxy";
import { bodyTooLarge } from "@/lib/account/security";
import { isLang, translateTexts, TranslateError } from "./libre";
import { translatePdf, TooManyPages } from "./pdf";

const MAX_TEXT = () => Number(process.env.TRANSLATE_MAX_CHARS ?? 20_000);
const source = (v: unknown) => (v === "auto" || v === undefined || v === null || v === "" ? "auto" : isLang(v) ? v : null);

const upstreamFail = (e: unknown) => {
  if (e instanceof TranslateError) return fail(e.code === "unavailable" ? "unavailable" : "upstream", e.code === "unavailable" ? 503 : 502);
  if (e instanceof TooManyPages) return fail("too_large", 413);
  console.error("translate failed", e);
  return fail("bad_type", 422);
};

/** POST /api/translate-text — JSON { text, source?: "auto"|"pt"|"en"|"es", target } → { text, source, target }. */
export async function handleTranslateText(req: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  let body: { text?: unknown; source?: unknown; target?: unknown };
  const big = bodyTooLarge(req, 1024 * 1024);
  if (big) return big;
  try {
    body = await req.json();
  } catch {
    return fail("bad_request", 400);
  }
  const src = source(body.source);
  if (typeof body.text !== "string" || !body.text.trim() || !src || !isLang(body.target)) return fail("bad_request", 400);
  if (body.text.length > MAX_TEXT()) return fail("too_large", 413);
  const paragraphs = body.text.split(/\n/);
  try {
    const out = await translateTexts(paragraphs, src, body.target, fetchImpl);
    return Response.json({ text: out.join("\n"), source: src, target: body.target }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return upstreamFail(e);
  }
}

/** POST /api/tools/translate (multipart: fileInput, sourceLang, targetLang) → translated PDF. */
export async function handleTranslatePdf(req: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const big = bodyTooLarge(req, maxUploadBytes() + 1024 * 1024);
  if (big) return big;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("bad_request", 400);
  }
  const file = form.get("fileInput");
  if (!(file instanceof File)) return fail("no_file", 400);
  if (file.size > maxUploadBytes()) return fail("too_large", 413);
  const src = source(form.get("sourceLang"));
  const target = form.get("targetLang") ?? "en";
  if (!src || !isLang(target)) return fail("bad_request", 400);
  const data = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...data.slice(0, 5)) !== "%PDF-") return fail("bad_type", 422);
  try {
    const { pdf } = await translatePdf(data, src, target, fetchImpl);
    const name = (file.name.replace(/\.pdf$/i, "") || "document").replace(/[^\w.-]+/g, "_");
    return new Response(Buffer.from(pdf), {
      headers: { "content-type": "application/pdf", "cache-control": "no-store", "content-disposition": `attachment; filename="${name}-${target}.pdf"` },
    });
  } catch (e) {
    return upstreamFail(e);
  }
}
