import { createSession } from "@/lib/relay/store";
import { clientIp, rateLimit } from "@/lib/live/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!rateLimit(`relay-new:${clientIp(req)}`, 12, 10 * 60 * 1000)) return Response.json({ error: "rate_limited" }, { status: 429 });
  const s = createSession();
  if ("error" in s) return Response.json(s, { status: 503 });
  return Response.json({ ...s, ttl: s.expiresAt - Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
