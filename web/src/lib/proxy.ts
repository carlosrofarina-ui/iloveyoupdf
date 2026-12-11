import { getTool } from "./tools";

export type ErrorCode = "unknown_tool" | "no_file" | "too_many_files" | "too_large" | "bad_type" | "missing_field" | "upstream" | "unavailable" | "bad_request" | "no_tables";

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
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxUploadBytes() + 1024 * 1024) return fail("too_large", 413);
  let input: FormData;
  try {
    input = await req.formData();
  } catch {
    return fail("bad_request", 400);
  }
  const built = buildUpstreamForm(toolId, input);
  if ("error" in built) return fail(built.error, built.status);
  const base = process.env.STIRLING_URL ?? "http://localhost:8080";
  let res: Response;
  try {
    res = await fetchImpl(base.replace(/\/$/, "") + built.endpoint, {
      method: "POST",
      body: built.form,
      signal: AbortSignal.timeout(Number(process.env.STIRLING_TIMEOUT_MS ?? 300_000)),
    });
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
  const cd = res.headers.get("content-disposition");
  headers.set("content-disposition", cd ?? `attachment; filename="iloveyoupdf-${toolId}.${built.out}"`);
  return new Response(res.body, { status: 200, headers });
}
