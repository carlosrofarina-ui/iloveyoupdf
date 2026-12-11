/**
 * Phone → computer relay: short-lived sessions held only in this process's memory.
 * Nothing touches the disk; sessions and their files vanish after TTL or once downloaded.
 */
import { randomBytes, randomUUID } from "crypto";

export const TTL_MS = 15 * 60 * 1000;
export const MAX_FILES = 20;
export const MAX_SESSIONS = 500;
export const maxFileBytes = () => Number(process.env.RELAY_MAX_MB ?? process.env.MAX_UPLOAD_MB ?? 50) * 1024 * 1024;
export const maxTotalBytes = () => Number(process.env.RELAY_TOTAL_MB ?? 400) * 1024 * 1024;

export type RelayError = "not_found" | "too_large" | "too_many_files" | "busy" | "bad_type";

interface RelayFile { id: string; name: string; type: string; data: Uint8Array; at: number }
interface Session { code: string; expiresAt: number; files: RelayFile[] }

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o/1/l/i
const g = globalThis as unknown as { __relay?: Map<string, Session> };
const sessions: Map<string, Session> = (g.__relay ??= new Map());

export const isCode = (c: string) => /^[a-z2-9]{10}$/.test(c);
const ALLOWED = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif)|application\/zip)$/;

export function newCode(): string {
  const b = randomBytes(10);
  return Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join("");
}

/** Drops expired sessions; returns bytes still held. */
export function sweep(now = Date.now()): number {
  let total = 0;
  for (const [k, s] of sessions) {
    if (s.expiresAt <= now) sessions.delete(k);
    else total += s.files.reduce((a, f) => a + f.data.length, 0);
  }
  return total;
}

export function createSession(now = Date.now()): { code: string; expiresAt: number } | { error: RelayError } {
  sweep(now);
  if (sessions.size >= MAX_SESSIONS) return { error: "busy" };
  let code = newCode();
  while (sessions.has(code)) code = newCode();
  const s: Session = { code, expiresAt: now + TTL_MS, files: [] };
  sessions.set(code, s);
  return { code, expiresAt: s.expiresAt };
}

function live(code: string, now: number): Session | null {
  const s = sessions.get(code);
  if (!s) return null;
  if (s.expiresAt <= now) { sessions.delete(code); return null; }
  return s;
}

export function getSession(code: string, now = Date.now()) {
  const s = live(code, now);
  if (!s) return null;
  return { expiresAt: s.expiresAt, files: s.files.map(({ id, name, type, data }) => ({ id, name, type, size: data.length })) };
}

export function addFile(code: string, file: { name: string; type: string; data: Uint8Array }, now = Date.now()): { id: string } | { error: RelayError } {
  const s = live(code, now);
  if (!s) return { error: "not_found" };
  if (!ALLOWED.test(file.type)) return { error: "bad_type" };
  if (file.data.length > maxFileBytes()) return { error: "too_large" };
  if (s.files.length >= MAX_FILES) return { error: "too_many_files" };
  if (sweep(now) + file.data.length > maxTotalBytes()) return { error: "busy" };
  const id = randomUUID();
  const name = file.name.replace(/[\\/\u0000-\u001f"]/g, "_").slice(0, 120) || "scan";
  s.files.push({ id, name, type: file.type, data: file.data, at: now });
  return { id };
}

/** Hands a file over once: it is removed from memory as it is read. */
export function takeFile(code: string, id: string, now = Date.now()): RelayFile | null {
  const s = live(code, now);
  if (!s) return null;
  const i = s.files.findIndex((f) => f.id === id);
  if (i < 0) return null;
  return s.files.splice(i, 1)[0];
}

export function endSession(code: string) {
  sessions.delete(code);
}
