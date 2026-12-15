/**
 * "Escanear com o celular" (live scan): a computer opens a pairing session, the phone uploads each
 * page as it is shot, and the computer receives it at once over Server-Sent Events.
 *
 * Everything lives in this process's memory (no disk, no database): pages are dropped as the
 * computer downloads them, and the whole session when it ends, goes idle or reaches its maximum age.
 *
 * Two independent secrets, both 256-bit and compared in constant time:
 *  - `host`: kept by the computer that created the session (events, downloads, end).
 *  - `secret`: carried by the QR code to the phone (uploads, presence). It travels in the URL
 *    fragment, so it never reaches server logs through the page request.
 */
import { randomBytes, randomUUID, timingSafeEqual } from "crypto";
import { isCode, newCode } from "@/lib/relay/store";

const mb = (name: string, def: number) => Number(process.env[name] ?? def) * 1024 * 1024;
export const IDLE_MS = 15 * 60 * 1000;
export const MAX_AGE_MS = 60 * 60 * 1000;
export const PHONE_STALE_MS = 25 * 1000;
export const MAX_PAGES = 100;
export const MAX_SESSIONS = 200;
export const maxPageBytes = () => mb("LIVE_PAGE_MB", 15);
export const maxSessionBytes = () => mb("LIVE_SESSION_MB", 200);
export const maxTotalBytes = () => mb("LIVE_TOTAL_MB", 1024);
const ALLOWED = /^image\/(jpeg|png|webp)$/;

export type LiveError = "not_found" | "forbidden" | "too_large" | "too_many_pages" | "session_full" | "busy" | "bad_type";
export type EndReason = "closed" | "expired" | "finished";
export type LiveEvent =
  | { type: "hello"; expiresAt: number; phone: boolean; pages: PageInfo[]; received: number }
  | { type: "page"; page: PageInfo }
  | { type: "phone"; connected: boolean }
  | { type: "progress"; n: number; total: number }
  | { type: "end"; reason: EndReason };
export interface PageInfo { id: string; seq: number; size: number; type: string }

interface LivePage extends PageInfo { data: Uint8Array }
interface Session {
  code: string;
  host: Buffer;
  secret: Buffer;
  createdAt: number;
  lastActive: number;
  seq: number;
  bytes: number; // bytes accepted over the session's life (the per-session limit)
  pages: LivePage[]; // waiting to be downloaded by the computer
  keys: Map<string, PageInfo>; // phone's idempotency key → page (a resent page is not added twice)
  phoneSeen: number;
  phone: boolean;
  listeners: Set<(e: LiveEvent) => void>;
}

const g = globalThis as unknown as { __live?: Map<string, Session>; __liveTimer?: ReturnType<typeof setInterval> };
const sessions: Map<string, Session> = (g.__live ??= new Map());

const token = () => randomBytes(32).toString("base64url");
export const isToken = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9_-]{43}$/.test(t);
const same = (a: Buffer, t: unknown) => isToken(t) && timingSafeEqual(a, Buffer.from(t));

const expiresAt = (s: Session) => Math.min(s.lastActive + IDLE_MS, s.createdAt + MAX_AGE_MS);
const emit = (s: Session, e: LiveEvent) => s.listeners.forEach((fn) => { try { fn(e); } catch { /* listener gone */ } });
const info = ({ id, seq, size, type }: PageInfo): PageInfo => ({ id, seq, size, type });
const held = () => [...sessions.values()].reduce((a, s) => a + s.pages.reduce((b, p) => b + p.data.length, 0), 0);

function drop(s: Session, reason: EndReason) {
  sessions.delete(s.code);
  emit(s, { type: "end", reason });
  s.listeners.clear();
  s.pages.length = 0;
}

/** Ends idle/old sessions and marks phones that stopped pinging as disconnected. */
export function sweep(now = Date.now()) {
  for (const s of [...sessions.values()]) {
    if (expiresAt(s) <= now) { drop(s, "expired"); continue; }
    if (s.phone && now - s.phoneSeen > PHONE_STALE_MS) { s.phone = false; emit(s, { type: "phone", connected: false }); }
  }
}

if (!g.__liveTimer && typeof setInterval === "function") {
  g.__liveTimer = setInterval(() => sweep(), 5000);
  g.__liveTimer.unref?.();
}

function live(code: string, now: number): Session | null {
  if (!isCode(code)) return null;
  const s = sessions.get(code);
  if (!s) return null;
  if (expiresAt(s) <= now) { drop(s, "expired"); return null; }
  return s;
}

export function createSession(now = Date.now()): { code: string; host: string; secret: string; expiresAt: number } | { error: LiveError } {
  sweep(now);
  if (sessions.size >= MAX_SESSIONS) return { error: "busy" };
  let code = newCode();
  while (sessions.has(code)) code = newCode();
  const host = token(), secret = token();
  const s: Session = {
    code, host: Buffer.from(host), secret: Buffer.from(secret), createdAt: now, lastActive: now, seq: 0, bytes: 0,
    pages: [], keys: new Map(), phoneSeen: 0, phone: false, listeners: new Set(),
  };
  sessions.set(code, s);
  return { code, host, secret, expiresAt: expiresAt(s) };
}

type Who = { host: unknown } | { secret: unknown };
function authed(code: string, who: Who, now: number): Session | { error: LiveError } {
  const s = live(code, now);
  if (!s) return { error: "not_found" };
  const ok = "host" in who ? same(s.host, who.host) : same(s.secret, who.secret);
  return ok ? s : { error: "forbidden" };
}

/** Phone: what it needs to know before and while sending. Also counts as presence. */
export function phoneStatus(code: string, secret: unknown, now = Date.now()) {
  const s = authed(code, { secret }, now);
  if ("error" in s) return s;
  touchPhone(s, now);
  return { expiresAt: expiresAt(s), received: s.seq, maxPages: MAX_PAGES, maxPageBytes: maxPageBytes() };
}

function touchPhone(s: Session, now: number) {
  s.phoneSeen = now;
  s.lastActive = now;
  if (!s.phone) { s.phone = true; emit(s, { type: "phone", connected: true }); }
}

/** Phone heartbeat, optionally with "sending n of total". */
export function ping(code: string, secret: unknown, progress?: { n: number; total: number }, now = Date.now()): { ok: true } | { error: LiveError } {
  const s = authed(code, { secret }, now);
  if ("error" in s) return s;
  touchPhone(s, now);
  if (progress && Number.isInteger(progress.n) && Number.isInteger(progress.total) && progress.total > 0 && progress.total <= MAX_PAGES && progress.n >= 0 && progress.n <= progress.total)
    emit(s, { type: "progress", n: progress.n, total: progress.total });
  return { ok: true };
}

/** Phone uploads one page. `key` makes a resend after a dropped connection harmless. */
export function addPage(code: string, secret: unknown, page: { type: string; data: Uint8Array; key?: string }, now = Date.now()): (PageInfo & { duplicate: boolean }) | { error: LiveError } {
  const s = authed(code, { secret }, now);
  if ("error" in s) return s;
  const key = page.key && /^[\w-]{1,64}$/.test(page.key) ? page.key : undefined;
  const dup = key ? s.keys.get(key) : undefined;
  if (dup) { touchPhone(s, now); return { ...dup, duplicate: true }; }
  const type = page.type.toLowerCase().split(";")[0].trim();
  if (!ALLOWED.test(type)) return { error: "bad_type" };
  if (page.data.length === 0 || page.data.length > maxPageBytes()) return { error: "too_large" };
  if (s.seq >= MAX_PAGES) return { error: "too_many_pages" };
  if (s.bytes + page.data.length > maxSessionBytes()) return { error: "session_full" };
  sweep(now);
  if (held() + page.data.length > maxTotalBytes()) return { error: "busy" };
  const p: LivePage = { id: randomUUID(), seq: ++s.seq, size: page.data.length, type, data: page.data };
  s.bytes += p.size;
  s.pages.push(p);
  if (key) s.keys.set(key, info(p));
  touchPhone(s, now);
  emit(s, { type: "page", page: info(p) });
  return { ...info(p), duplicate: false };
}

/** Computer downloads a page once; it leaves the server's memory as it is handed over. */
export function takePage(code: string, host: unknown, id: string, now = Date.now()): LivePage | { error: LiveError } {
  const s = authed(code, { host }, now);
  if ("error" in s) return s;
  const i = s.pages.findIndex((p) => p.id === id);
  if (i < 0) return { error: "not_found" };
  return s.pages.splice(i, 1)[0];
}

/** Computer listens. The first event is a snapshot (pages not yet downloaded, phone state). */
export function subscribe(code: string, host: unknown, fn: (e: LiveEvent) => void, now = Date.now()): (() => void) | { error: LiveError } {
  const s = authed(code, { host }, now);
  if ("error" in s) return s;
  s.listeners.add(fn);
  fn({ type: "hello", expiresAt: expiresAt(s), phone: s.phone, pages: s.pages.map(info), received: s.seq });
  return () => s.listeners.delete(fn);
}

/** When the session ends, or null if it already has. Only the phone's activity extends it. */
export function hostAlive(code: string, host: unknown, now = Date.now()): number | null {
  const s = authed(code, { host }, now);
  if ("error" in s) return null;
  return expiresAt(s);
}

/** Either side ends the session: pages still held are deleted. */
export function endSession(code: string, who: Who, reason: EndReason = "closed", now = Date.now()): boolean {
  const s = authed(code, who, now);
  if ("error" in s) return false;
  drop(s, reason);
  return true;
}

/** For tests and diagnostics. */
export const stats = () => ({ sessions: sessions.size, bytes: held() });

// ---- per-IP rate limit (fixed window, in memory) ----
const hits: Map<string, { n: number; until: number }> = ((globalThis as unknown as { __liveHits?: Map<string, { n: number; until: number }> }).__liveHits ??= new Map());
export function rateLimit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.until <= now) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.until <= now) { hits.set(key, { n: 1, until: now + windowMs }); return true; }
  h.n++;
  return h.n <= max;
}
export const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
