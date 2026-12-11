import { isCode, takeFile } from "@/lib/relay/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Downloads a received file once; it is dropped from memory as it is handed over. */
export async function GET(_: Request, { params }: { params: Promise<{ code: string; id: string }> }) {
  const { code, id } = await params;
  const f = isCode(code) ? takeFile(code, id) : null;
  if (!f) return Response.json({ error: "not_found" }, { status: 404 });
  return new Response(f.data as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": f.type,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
