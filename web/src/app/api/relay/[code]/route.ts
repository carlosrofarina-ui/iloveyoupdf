import { addFile, endSession, getSession, isCode, maxFileBytes } from "@/lib/relay/store";
import { clientIp, rateLimit } from "@/lib/live/store";
import { bodyTooLarge } from "@/lib/account/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };
const noStore = { "Cache-Control": "no-store" };
const status = { not_found: 404, too_large: 413, too_many_files: 400, busy: 503, bad_type: 415 } as const;

/** Desktop polls this for the files the phone sent. */
export async function GET(_: Request, { params }: Ctx) {
  const { code } = await params;
  const s = isCode(code) ? getSession(code) : null;
  if (!s) return Response.json({ error: "not_found" }, { status: 404, headers: noStore });
  return Response.json(s, { headers: noStore });
}

/** Phone uploads one file (multipart field "file"). */
export async function POST(req: Request, { params }: Ctx) {
  const { code } = await params;
  // navigator.sendBeacon (page closed) can only POST
  if (new URL(req.url).searchParams.has("end")) { if (isCode(code)) endSession(code); return new Response(null, { status: 204 }); }
  if (!isCode(code) || !getSession(code)) return Response.json({ error: "not_found" }, { status: 404 });
  if (!rateLimit(`relay-up:${clientIp(req)}`, 120, 60_000)) return Response.json({ error: "rate_limited" }, { status: 429 });
  const big = bodyTooLarge(req, maxFileBytes() + 64 * 1024);
  if (big) return big;
  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  if (!(file instanceof File)) return Response.json({ error: "no_file" }, { status: 400 });
  const r = addFile(code, { name: file.name, type: file.type, data: new Uint8Array(await file.arrayBuffer()) });
  if ("error" in r) return Response.json(r, { status: status[r.error] });
  return Response.json(r, { status: 201 });
}

/** Desktop closes the session early. */
export async function DELETE(_: Request, { params }: Ctx) {
  const { code } = await params;
  if (isCode(code)) endSession(code);
  return new Response(null, { status: 204 });
}
