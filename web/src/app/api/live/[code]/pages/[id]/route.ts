import { takePage } from "@/lib/live/store";
import { fail, hostOf } from "@/lib/live/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Computer downloads a page once (X-Live-Host); it leaves the server's memory as it is handed over. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string; id: string }> }) {
  const { code, id } = await params;
  const p = takePage(code, hostOf(req), id);
  if ("error" in p) return fail(p.error);
  return new Response(p.data as Uint8Array<ArrayBuffer>, {
    headers: { "Content-Type": p.type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Page-Seq": String(p.seq) },
  });
}
