import { getTool } from "./tools";
import { bodyTooLarge } from "./account/security";
import { CONVERT_TOOLS, convertTool } from "./convert/server";

export type ErrorCode = "unknown_tool" | "no_file" | "too_many_files" | "too_large" | "bad_type" | "missing_field" | "upstream" | "unavailable" | "bad_request" | "no_tables" | "msg_missing_date";

export const maxUploadBytes = () => Number(process.env.MAX_UPLOAD_MB ?? 100) * 1024 * 1024;

export function fail(code: ErrorCode, status: number) {
  return Response.json({ error: code }, { status });
}

/** Builds the Stirling request body from the client form. Returns an error code or the form to send. */
export function buildUpstreamForm(toolId: string, input: FormData): { error: ErrorCode; status: number } | { endpoint: string; form: FormData; out: string } {
  const tool = getTool(toolId);
  if (!tool || !tool.endpoint) return { error: "unknown_tool", status: 404 };
  const files = input.getAll("fileInput").filter((f): f is File => typeof f !== "string");
  if (files.length < tool.min) return { error: "no_file", status: 400 };
  if (files.length > tool.max) return { error: "too_many_files", status: 400 };
  const extra = input.get("imageFile");
  const total = files.reduce((s, f) => s + f.size, 0) + (extra instanceof File ? extra.size : 0);
  if (total > maxUploadBytes()) return { error: "too_large", status: 413 };
  const form = new FormData();
  for (const f of files) form.append("fileInput", f, f.name);
  if (tool.runner === "sign") {
    if (!(extra instanceof File)) return { error: "no_file", status: 400 };
    form.append("imageFile", extra, extra.name || "signature.png");
  }
  for (const field of tool.fields) {
    const v = input.get(field.name);
    const value = typeof v === "string" ? v : field.default ?? "";
    if ("required" in field && field.required && !value.trim()) return { error: "missing_field", status: 400 };
    if (field.kind === "select" && !field.choices.includes(value)) return { error: "bad_request", status: 400 };
    if (field.kind === "number" && value !== "" && !Number.isFinite(Number(value))) return { error: "bad_request", status: 400 };
    form.append(("send" in field && field.send) || field.name, value);
  }
  for (const [k, v] of Object.entries(tool.fixed ?? {})) form.append(k, v);
  return { endpoint: tool.endpoint, form, out: tool.out };
}

export async function proxyTool(toolId: string, req: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const big = bodyTooLarge(req, maxUploadBytes() + 1024 * 1024);
  if (big) return big;
  let input: FormData;
  try {
    input = await req.formData();
  } catch {
    return fail("bad_request", 400);
  }
  const base = process.env.STIRLING_URL ?? "http://localhost:8080";
  const timeout = () => AbortSignal.timeout(Number(process.env.STIRLING_TIMEOUT_MS ?? 300_000));
  if (CONVERT_TOOLS.has(toolId)) {
    return convertTool(toolId, input, (endpoint, form) => fetchImpl(base.replace(/\/$/, "") + endpoint, { method: "POST", body: form, signal: timeout() }));
  }
  const built = buildUpstreamForm(toolId, input);
  if ("error" in built) return fail(built.error, built.status);
  const url = base.replace(/\/$/, "") + built.endpoint;
  const call = () => fetchImpl(url, {
    method: "POST",
    body: built.form,
    signal: timeout(),
  });
  if (built.out in OFFICE) return proxyOffice(toolId, built.out as OfficeKind, call);
  if (toolId === "sanitize-pdf") return proxySanitize(call, built.form.get("removeEmbeddedFiles") === "true");
  let res: Response;
  try {
    res = await call();
  } catch {
    return fail("unavailable", 503);
  }
  // Stirling answers 204 for PDF→Excel when the PDF has no tables
  if (res.status === 204) return fail("no_tables", 422);
  if (!res.ok || !res.body) {
    // 4xx from Stirling usually means a wrong password or invalid input
    return fail(res.status >= 400 && res.status < 500 ? "bad_type" : "upstream", 502);
  }
  const headers = new Headers({
    "content-type": res.headers.get("content-type") ?? "application/octet-stream",
    "cache-control": "no-store",
  });
  headers.set("content-disposition", attachment(res.headers.get("content-disposition"), `iloveyoupdf-${toolId}.${built.out}`));
  headers.set("x-content-type-options", "nosniff");
  if (getTool(toolId)?.group === "toPdf" && built.out === "pdf") {
    const { brandConversion } = await import("./pdf-logo-server");
    const bytes = await brandConversion(new Uint8Array(await res.arrayBuffer()));
    return new Response(bytes as BodyInit, { status: 200, headers });
  }
  return new Response(res.body, { status: 200, headers });
}

/**
 * Results are always downloads, never rendered on our origin (an HTML/SVG result shown inline would run
 * as our site). Stirling's file name is kept; "inline" becomes "attachment".
 */
export function attachment(upstream: string | null, fallback: string): string {
  const m = upstream && !/[\r\n]/.test(upstream) ? /^\s*(?:inline|attachment)\s*;(.+)$/i.exec(upstream) : null;
  if (m) return `attachment;${m[1]}`;
  return `attachment; filename="${fallback.replace(/[^\w.-]/g, "_")}"`;
}

type OfficeKind = "docx" | "pptx" | "xlsx";
const OFFICE: Record<OfficeKind, { entry: RegExp; type: string }> = {
  docx: { entry: /^word\/document\.xml$/, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  pptx: { entry: /^ppt\//, type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  xlsx: { entry: /^xl\//, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
};

/** True if buf is a complete zip (end-of-central-directory found) whose central directory lists the part the format needs. */
export function officeZipOk(buf: Uint8Array, kind: OfficeKind): boolean {
  if (buf.length < 22 || buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 3 || buf[3] !== 4) return false;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return false;
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > eocd || dv.getUint32(p, true) !== 0x02014b50) return false;
    const nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true);
    if (OFFICE[kind].entry.test(dec.decode(buf.subarray(p + 46, p + 46 + nameLen)))) return true;
    p += 46 + nameLen + extra + comment;
  }
  return false;
}

/**
 * Office outputs (PDF→Word/PowerPoint/Excel) are buffered and validated before answering, so the user never
 * gets a 200 with a broken file. One retry on a network error, a 5xx or an invalid body; 4xx is not retried.
 */
async function proxyOffice(toolId: string, kind: OfficeKind, call: () => Promise<Response>): Promise<Response> {
  let last: Response = fail("upstream", 502);
  for (let attempt = 1; attempt <= 2; attempt++) {
    let res: Response;
    try {
      res = await call();
    } catch (e) {
      console.warn(`[proxy] ${toolId} attempt ${attempt}: fetch failed: ${(e as Error).message}`);
      last = fail("unavailable", 503);
      continue;
    }
    if (res.status === 204) return fail("no_tables", 422);
    if (res.status >= 400 && res.status < 500) return fail("bad_type", 502);
    let buf: Uint8Array;
    try {
      buf = new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      console.warn(`[proxy] ${toolId} attempt ${attempt}: body read failed: ${(e as Error).message}`);
      last = fail("upstream", 502);
      continue;
    }
    if (res.ok && officeZipOk(buf, kind)) {
      return new Response(buf as BodyInit, {
        status: 200,
        headers: {
          "content-type": OFFICE[kind].type,
          "content-length": String(buf.length),
          "cache-control": "no-store",
          "content-disposition": attachment(res.headers.get("content-disposition"), `iloveyoupdf-${toolId}.${kind}`),
          "x-content-type-options": "nosniff",
        },
      });
    }
    const head = Array.from(buf.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    console.warn(`[proxy] ${toolId} attempt ${attempt}: invalid ${kind} from Stirling: status=${res.status} type=${res.headers.get("content-type")} bytes=${buf.length} head=${head}`);
    last = fail("upstream", 502);
  }
  return last;
}

/**
 * Sanitize: Stirling 3.5.0 drops the attachments name tree but keeps catalog/page /AF entries and leaves unlinked
 * objects (with the attached file's bytes) in the file. The result is finished here (same pass for the site and
 * the app), checked to open, and only then sent.
 */
async function proxySanitize(call: () => Promise<Response>, embeddedFiles: boolean): Promise<Response> {
  let res: Response;
  try { res = await call(); } catch { return fail("unavailable", 503); }
  if (!res.ok) return fail(res.status >= 400 && res.status < 500 ? "bad_type" : "upstream", 502);
  const { finishSanitize, opensOk } = await import("./sanitize");
  let out: Uint8Array;
  try {
    out = (await finishSanitize(new Uint8Array(await res.arrayBuffer()), { embeddedFiles })).bytes;
  } catch (e) {
    console.warn(`[proxy] sanitize-pdf: finishing failed: ${(e as Error).message}`);
    return fail("upstream", 502);
  }
  if (!(await opensOk(out))) return fail("upstream", 502);
  return new Response(out as BodyInit, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-length": String(out.length),
      "cache-control": "no-store",
      "content-disposition": attachment(res.headers.get("content-disposition"), "iloveyoupdf-sanitize-pdf.pdf"),
      "x-content-type-options": "nosniff",
    },
  });
}
