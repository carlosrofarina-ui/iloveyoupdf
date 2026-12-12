import { withUser, jsonError } from "@/lib/account/api";
import { cloudEnabled, disconnect, isProvider } from "@/lib/account/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** DELETE → disconnects Drive / Dropbox: tokens are deleted here and revoked at the provider. */
export const DELETE = withUser(async (uid, _req, { params }: { params: Promise<{ provider: string }> }) => {
  const { provider } = await params;
  if (!isProvider(provider) || !cloudEnabled(provider)) return jsonError("not_found", 404);
  await disconnect(uid, provider);
  return Response.json({ ok: true });
});
