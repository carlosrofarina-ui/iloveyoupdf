import { createSession } from "@/lib/relay/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const s = createSession();
  if ("error" in s) return Response.json(s, { status: 503 });
  return Response.json({ ...s, ttl: s.expiresAt - Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
