import type { LiveError } from "./store";

export const STATUS: Record<LiveError | "rate_limited", number> = {
  not_found: 404, forbidden: 403, too_large: 413, too_many_pages: 409, session_full: 409, busy: 503, bad_type: 415, rate_limited: 429,
};
export const noStore = { "Cache-Control": "no-store" };
export const fail = (error: LiveError | "rate_limited") => Response.json({ error }, { status: STATUS[error], headers: noStore });
export const hostOf = (req: Request) => req.headers.get("x-live-host") ?? new URL(req.url).searchParams.get("h");
export const secretOf = (req: Request) => req.headers.get("x-live-secret") ?? new URL(req.url).searchParams.get("s");
