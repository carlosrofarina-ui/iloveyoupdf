import { clientIp, createSession, rateLimit } from "@/lib/live/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Computer opens a live-scan session: returns the code, its own token and the phone's secret (for the QR). */
export async function POST(req: Request) {
  if (!rateLimit(`live-new:${clientIp(req)}`, 12, 10 * 60 * 1000)) return Response.json({ error: "rate_limited" }, { status: 429 });
  const s = createSession();
  if ("error" in s) return Response.json(s, { status: 503 });
  return Response.json(s, { headers: { "Cache-Control": "no-store" } });
}
