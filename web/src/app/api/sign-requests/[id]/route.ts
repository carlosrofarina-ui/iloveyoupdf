import { withUser, jsonError } from "@/lib/account/api";
import { deleteRequest, originalPdf, ownedRequest, ownerView, signedPdf } from "@/lib/account/signreq";
import { signedName } from "@/lib/sign/geometry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** GET → status JSON; GET ?download=signed|original → the PDF (signed one includes the audit page). */
export const GET = withUser(async (uid, req, { params }: Ctx) => {
  const r = await ownedRequest(uid, (await params).id);
  if (!r) return jsonError("not_found", 404);
  const dl = new URL(req.url).searchParams.get("download");
  if (!dl) return Response.json({ request: ownerView(r) }, { headers: { "cache-control": "no-store" } });
  if (dl === "signed" && r.status !== "signed") return jsonError("not_signed", 409);
  const bytes = dl === "signed" ? await signedPdf(r.id) : await originalPdf(r.id);
  const name = dl === "signed" ? signedName(r.fileName) : r.fileName;
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "application/pdf", "cache-control": "private, no-store", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` },
  });
});

export const DELETE = withUser(async (uid, _req, { params }: Ctx) =>
  (await deleteRequest(uid, (await params).id)) ? new Response(null, { status: 204 }) : jsonError("not_found", 404));
