import { withUser, jsonError } from "@/lib/account/api";
import { accessToken, driveAppId, drivePickerEnabled } from "@/lib/account/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET → what the Google Picker needs in the browser: the user's own short-lived token (drive.file scope),
 * the API key and the app id. 409 when Drive is not connected yet.
 */
export const GET = withUser(async (uid, _req, { params }: { params: Promise<{ provider: string }> }) => {
  if ((await params).provider !== "gdrive" || !drivePickerEnabled()) return jsonError("not_found", 404);
  const token = await accessToken(uid, "gdrive").catch(() => null);
  if (!token) return jsonError("not_connected", 409);
  return Response.json({ token, apiKey: process.env.GDRIVE_API_KEY, appId: driveAppId() }, { headers: { "cache-control": "no-store" } });
});
