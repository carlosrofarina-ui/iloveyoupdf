import { auth, googleEnabled } from "@/auth";
import { accountsEnabled } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the header needs: are accounts on, is Google sign-in on, who is signed in. */
export async function GET() {
  if (!accountsEnabled()) return Response.json({ enabled: false, google: false, user: null });
  const s = await auth();
  const user = s?.user?.id ? { id: s.user.id, name: s.user.name ?? null, email: s.user.email ?? null } : null;
  return Response.json({ enabled: true, google: googleEnabled(), user }, { headers: { "cache-control": "no-store" } });
}
