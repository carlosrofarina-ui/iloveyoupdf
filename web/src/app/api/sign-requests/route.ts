import { withUser, jsonError } from "@/lib/account/api";
import { createRequest, listRequests, ownerView } from "@/lib/account/signreq";
import { maxUploadBytes } from "@/lib/proxy";
import { emailSignRequest } from "@/lib/account/signmail";
import { clientIp, normEmail, validEmail } from "@/lib/account/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withUser(async (uid) => Response.json({ requests: await listRequests(uid) }, { headers: { "cache-control": "no-store" } }));

/** POST multipart: file (PDF), fields (JSON [{page,x,y,w,h}] as page fractions), days (1–30), signerEmail?, locale? → 201 { request, emailed }. */
export const POST = withUser(async (uid, req) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError("bad_request", 400);
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return jsonError("no_file", 400);
  if (file.size > maxUploadBytes()) return jsonError("too_large", 413);
  let fields: unknown;
  try {
    fields = JSON.parse(String(form.get("fields") ?? ""));
  } catch {
    return jsonError("bad_fields", 400);
  }
  const rawEmail = normEmail(String(form.get("signerEmail") ?? ""));
  if (rawEmail && !validEmail(rawEmail)) return jsonError("invalid_email", 400);
  const locale = String(form.get("locale") ?? "") || null;
  const res = await createRequest(uid, { fileName: file.name, pdf: new Uint8Array(await file.arrayBuffer()), fields, days: Number(form.get("days") ?? 7), signerEmail: rawEmail || null, locale });
  if ("error" in res) return jsonError(res.error ?? "bad_request", res.error === "bad_type" ? 422 : 400);
  // optional: send the link by e-mail (the link is returned either way)
  const emailed = await emailSignRequest(res.request, { origin: new URL(req.url).origin, ip: clientIp(req) });
  return Response.json({ request: ownerView(res.request), emailed }, { status: 201 });
});
