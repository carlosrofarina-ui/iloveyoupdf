import { currentUserId } from "@/auth";
import { accountsEnabled } from "@/lib/db";
import { bodyTooLarge, sameOrigin } from "./security";
import { maxUploadBytes } from "@/lib/proxy";

export const jsonError = (error: string, status: number) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/**
 * Wraps a route that needs a signed-in user: 404 when accounts are off, 403 on cross-site writes (CSRF),
 * 401 without a session.
 */
export function withUser<A extends unknown[]>(fn: (userId: string, req: Request, ...args: A) => Promise<Response>) {
  return async (req: Request, ...args: A): Promise<Response> => {
    if (!accountsEnabled()) return jsonError("accounts_disabled", 404);
    if (!sameOrigin(req)) return jsonError("csrf", 403);
    const big = bodyTooLarge(req, maxUploadBytes() + 1024 * 1024);
    if (big) return big;
    const uid = await currentUserId();
    if (!uid) return jsonError("unauthorized", 401);
    return fn(uid, req, ...args);
  };
}
