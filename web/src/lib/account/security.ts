import bcrypt from "bcryptjs";

export const BCRYPT_COST = 11;
export const hashPassword = (pw: string) => bcrypt.hash(pw, BCRYPT_COST);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export const normEmail = (e: string) => e.trim().toLowerCase();
export const validEmail = (e: string) => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
/** 8–128 chars, at least one letter and one digit. */
export const validPassword = (pw: string) => pw.length >= 8 && pw.length <= 128 && /\p{L}/u.test(pw) && /\d/.test(pw);

/** Fixed-window limiter kept in memory (one web container). */
export class RateLimiter {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(private max: number, private windowMs: number, private now: () => number = Date.now) {}
  /** Counts a hit; false when the key is over the limit. */
  hit(key: string): boolean {
    const t = this.now();
    const cur = this.hits.get(key);
    if (!cur || cur.until <= t) {
      this.hits.set(key, { n: 1, until: t + this.windowMs });
      if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.until <= t) this.hits.delete(k);
      return true;
    }
    cur.n++;
    return cur.n <= this.max;
  }
  reset(key: string) { this.hits.delete(key); }
}

/** Login: 5 tries per e-mail+IP and 30 per IP every 15 minutes. */
export const loginLimiter = new RateLimiter(Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5), 15 * 60_000);
export const ipLimiter = new RateLimiter(30, 15 * 60_000);
export const signupLimiter = new RateLimiter(Number(process.env.SIGNUP_MAX_PER_HOUR ?? 5), 60 * 60_000);

export function clientIp(req: Request | { headers: Headers }): string {
  const h = req.headers;
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim() || "unknown";
}

/**
 * CSRF guard for our own JSON/multipart routes (Auth.js protects its own with a token):
 * state-changing requests must come from this site (Origin, or Sec-Fetch-Site).
 */
export function sameOrigin(req: Request): boolean {
  if (req.method === "GET" || req.method === "HEAD") return true;
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  if (!origin) return site === "same-origin";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
