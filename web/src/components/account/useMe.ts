"use client";
import { useEffect, useState } from "react";

export type Provider = "gdrive" | "dropbox";
export interface Me {
  enabled: boolean;
  google: boolean;
  /** SMTP configured: password reset, e-mail verification, signing links by e-mail */
  mail: boolean;
  user: { id: string; name: string | null; email: string | null; verified: boolean; hasPassword?: boolean } | null;
  cloud: { enabled: Provider[]; connected: Provider[]; drivePicker: boolean };
}
const OFF: Me = { enabled: false, google: false, mail: false, user: null, cloud: { enabled: [], connected: [], drivePicker: false } };

let cache: Promise<Me> | null = null;
/** Account state shared by every component on the page (one request). */
export function loadMe(fresh = false): Promise<Me> {
  if (fresh || !cache)
    cache = fetch("/api/account/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : OFF))
      .catch(() => OFF);
  return cache;
}

export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    let live = true;
    loadMe().then((m) => live && setMe(m));
    return () => { live = false; };
  }, []);
  return me;
}

export const input = "mt-1 w-full h-12 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-3 text-base dark:bg-night focus:border-heart outline-none";
export const primary = "btn-glow inline-flex items-center justify-center gap-2 rounded-full hero-wash text-white px-6 py-3 font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)] disabled:opacity-60";
export const secondary = "inline-flex items-center justify-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-5 py-2.5 font-semibold hover:border-heart dark:hover:border-coral disabled:opacity-60";
export const fmtBytes = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
