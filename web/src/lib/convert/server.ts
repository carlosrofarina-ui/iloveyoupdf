/**
 * Document conversions behind /api/tools/<id> (EPUB, HTML, Markdown, EML, CSV). Each input's real type is
 * checked, Stirling 3.5.0 does the heavy work where it has an endpoint, and every output is validated
 * (complete PDF, EPUB package, HTML) before the user gets it. CSV → PDF runs here with the same code the
 * site runs in the browser, so the app gets the same result.
 */
import { getTool, type Tool } from "../tools";
import { attachment, fail, maxUploadBytes, type ErrorCode } from "../proxy";
import { epubOk, isPdf, isText, pdfOk, readZip } from "./check";
import { decodeCsv, readCsv } from "./csv";
import { csvToPdf, type Orientation } from "./csvpdf";
import { inspectMsg } from "./msg";
import { inlineCidImages, looksLikeEml } from "./eml";
import { mdDocument, type MdFont, type PageSize } from "./md";

export const CONVERT_TOOLS = new Set(["epub-to-pdf", "pdf-to-epub", "pdf-to-html", "markdown-to-pdf", "eml-to-pdf", "csv-to-pdf"]);

type Out = { body: Uint8Array; type: string; name: string };
type Upstream = (endpoint: string, form: FormData) => Promise<Response>;
class Fail extends Error { constructor(readonly code: ErrorCode, readonly status: number) { super(code); } }

const base = (name: string) => (name.replace(/\.[^.]+$/, "") || "document").slice(0, 120);
const blob = (b: Uint8Array, type: string) => new Blob([b as BlobPart], { type });

function select(tool: Tool, input: FormData, name: string): string {
  const f = tool.fields.find((x) => x.name === name);
  if (!f || f.kind !== "select") throw new Fail("bad_request", 400);
  const v = input.get(name);
  const value = typeof v === "string" && v !== "" ? v : f.default;
  if (!f.choices.includes(value)) throw new Fail("bad_request", 400);
  return value;
}

async function call(upstream: Upstream, endpoint: string, form: FormData): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await upstream(endpoint, form);
  } catch {
    throw new Fail("unavailable", 503);
  }
  // Stirling 3.5 may dereference a missing MAPI timestamp even on otherwise dated mail.
  // Do not retry deterministic parse errors or forward the exception and file name.
  if (res.status === 500 && endpoint.endsWith("/eml/pdf") && (form.get("fileInput") as File)?.name.endsWith(".msg")) {
    const detail = await res.text().catch(() => "");
    if (/this\.(?:date|creationDate|lastModificationDate|submitDate|deliveryDate).*?is null/i.test(detail))
      throw new Fail("msg_missing_date", 422);
    if (/could not be parsed as an Outlook email/i.test(detail)) throw new Fail("bad_type", 422);
  }
  if (!res.ok) throw new Fail(res.status >= 400 && res.status < 500 ? "bad_type" : "upstream", 502);
  try {
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    throw new Fail("upstream", 502);
  }
}

/** Stirling's call with one retry when the answer is not a valid file (4xx is not retried). */
async function callValid(upstream: Upstream, endpoint: string, build: () => FormData, ok: (b: Uint8Array) => boolean, tool: string): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++) {
    try {
      const out = await call(upstream, endpoint, build());
      if (ok(out)) return out;
      console.warn(`[convert] ${tool} attempt ${attempt}: invalid output (${out.length} bytes)`);
      if (attempt >= 2) throw new Fail("upstream", 502);
    } catch (e) {
      if (!(e instanceof Fail) || e.code === "bad_type" || e.status === 422 || attempt >= 2) throw e;
    }
  }
}

async function run(tool: Tool, file: File, input: FormData, upstream: Upstream): Promise<Out> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const name = base(file.name);
  const form = (fields: Record<string, string>, f: Blob = file, fname = file.name) => () => {
    const fd = new FormData();
    fd.append("fileInput", f, fname);
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return fd;
  };
  switch (tool.id) {
    case "epub-to-pdf": {
      if (!epubOk(buf)) throw new Fail("bad_type", 400);
      const pdf = await callValid(upstream, "/api/v1/convert/ebook/pdf", form({
        includeTableOfContents: select(tool, input, "includeTableOfContents"),
        includePageNumbers: select(tool, input, "includePageNumbers"),
        optimizeForEbook: "false",
      }), pdfOk, tool.id);
      return { body: pdf, type: "application/pdf", name: `${name}.pdf` };
    }
    case "pdf-to-epub": {
      if (!isPdf(buf)) throw new Fail("bad_type", 400);
      const epub = await callValid(upstream, "/api/v1/convert/pdf/epub", form({
        outputFormat: "EPUB", detectChapters: "true", targetDevice: select(tool, input, "targetDevice"),
      }), epubOk, tool.id);
      return { body: epub, type: "application/epub+zip", name: `${name}.epub` };
    }
    case "pdf-to-html": {
      if (!isPdf(buf)) throw new Fail("bad_type", 400);
      const htmlOk = (b: Uint8Array) => /<html[\s>]/i.test(Buffer.from(b.subarray(0, 4096)).toString("utf8"));
      const zip = await callValid(upstream, "/api/v1/convert/pdf/html", form({}), (b) => {
        const z = readZip(b);
        if (z) { try { return z.some((e) => /\.html?$/i.test(e.name) && htmlOk(e.data())); } catch { return false; } }
        return htmlOk(b);
      }, tool.id);
      const entries = readZip(zip);
      if (!entries) return { body: zip, type: "text/html; charset=utf-8", name: `${name}.html` };
      const files = entries.filter((e) => !e.name.endsWith("/"));
      // Stirling embeds the images as data: URIs, so usually there is one self-contained page: hand it over as is
      if (files.length === 1 && /\.html?$/i.test(files[0].name)) return { body: files[0].data(), type: "text/html; charset=utf-8", name: `${name}.html` };
      return { body: zip, type: "application/zip", name: `${name}-html.zip` };
    }
    case "markdown-to-pdf": {
      if (!isText(buf)) throw new Fail("bad_type", 400);
      const md = decodeCsv(buf).text;
      if (!md.trim()) throw new Fail("missing_field", 400);
      const html = mdDocument(md, select(tool, input, "font") as MdFont, select(tool, input, "pageSize") as PageSize, name);
      const pdf = await callValid(upstream, "/api/v1/convert/html/pdf", form({ zoom: "1" }, blob(new TextEncoder().encode(html), "text/html"), `${name}.html`), pdfOk, tool.id);
      return { body: pdf, type: "application/pdf", name: `${name}.pdf` };
    }
    case "eml-to-pdf": {
      const msg = /\.msg$/i.test(file.name);
      const inline = select(tool, input, "inlineImages") === "true";
      if (msg) {
        const kind = inspectMsg(buf);
        if (kind === "invalid") throw new Fail("bad_type", 400);
        if (kind === "missing_date") throw new Fail("msg_missing_date", 422);
      } else if (!looksLikeEml(buf)) throw new Fail("bad_type", 400);
      const inlined = !msg && inline ? inlineCidImages(buf) : null;
      const email = msg ? blob(buf, "application/vnd.ms-outlook") : inlined ? blob(inlined, "message/rfc822") : file;
      const pdf = await callValid(upstream, "/api/v1/convert/eml/pdf", form({
        includeAttachments: "false", includeAllRecipients: "true", maxAttachmentSizeMB: "10", downloadHtml: "false",
      }, email, msg ? `${name}.msg` : `${name}.eml`), pdfOk, tool.id);
      return { body: pdf, type: "application/pdf", name: `${name}.pdf` };
    }
    case "csv-to-pdf": {
      if (!isText(buf)) throw new Fail("bad_type", 400);
      const table = readCsv(buf);
      if (!table.rows.length && !table.header.some(Boolean)) throw new Fail("bad_type", 400);
      const pdf = await csvToPdf(table, {
        orientation: select(tool, input, "orientation") as Orientation,
        monospace: select(tool, input, "monospace") === "true",
      }, name);
      if (!pdfOk(pdf)) throw new Fail("upstream", 502);
      return { body: pdf, type: "application/pdf", name: `${name}.pdf` };
    }
  }
  throw new Fail("unknown_tool", 404);
}

const accepted = (tool: Tool, f: File) => {
  const ext = "." + (f.name.split(".").pop() ?? "").toLowerCase();
  return tool.accept.split(",").some((a) => a.startsWith(".") && a === ext);
};

export async function convertTool(toolId: string, input: FormData, upstream: Upstream): Promise<Response> {
  const tool = getTool(toolId);
  if (!tool || !CONVERT_TOOLS.has(toolId)) return fail("unknown_tool", 404);
  const files = input.getAll("fileInput").filter((f): f is File => typeof f !== "string");
  if (!files.length) return fail("no_file", 400);
  if (files.length > tool.max) return fail("too_many_files", 400);
  const file = files[0];
  if (file.size > maxUploadBytes()) return fail("too_large", 413);
  if (!accepted(tool, file)) return fail("bad_type", 400);
  try {
    const out = await run(tool, file, input, upstream);
    const body = out.type === "application/pdf"
      ? await (await import("../pdf-logo-server")).brandConversion(out.body)
      : out.body;
    return new Response(body as BodyInit, {
      status: 200,
      headers: {
        "content-type": out.type,
        "content-length": String(body.length),
        "cache-control": "no-store",
        "content-disposition": attachment(null, out.name),
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof Fail) return fail(e.code, e.status);
    console.warn(`[convert] ${toolId}: ${(e as Error).message}`);
    return fail("upstream", 502);
  }
}
