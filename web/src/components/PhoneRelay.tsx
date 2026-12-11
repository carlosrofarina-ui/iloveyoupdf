"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, QrCode, RefreshCw, Smartphone, X } from "lucide-react";

type Status = "off" | "starting" | "waiting" | "expired" | "error";
const POLL_MS = 2000;

/**
 * Desktop only: shows a QR code with a short-lived link. The phone opens it, scans or picks a
 * file and sends it; the file arrives here through polling and is passed to `onFiles`.
 */
export function PhoneRelay({ onFiles, compact = false }: { onFiles: (files: File[]) => void; compact?: boolean }) {
  const t = useTranslations("relay");
  const locale = useLocale();
  const [desktop, setDesktop] = useState(false);
  const [status, setStatus] = useState<Status>("off");
  const [session, setSession] = useState<{ code: string; expiresAt: number; url: string; svg: string } | null>(null);
  const [left, setLeft] = useState(0);
  const [received, setReceived] = useState<string[]>([]);
  const cb = useRef(onFiles);
  cb.current = onFiles;
  const busy = useRef(false);

  useEffect(() => setDesktop(!matchMedia("(pointer: coarse)").matches), []);

  const start = useCallback(async () => {
    setStatus("starting");
    setReceived([]);
    try {
      const r = await fetch("/api/relay", { method: "POST" });
      if (!r.ok) throw new Error();
      const { code, ttl } = (await r.json()) as { code: string; ttl: number };
      const url = `${location.origin}/${locale}/send/${code}`;
      const QR = await import("qrcode");
      const svg = await QR.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#1B2539", light: "#ffffff" } });
      setSession({ code, expiresAt: Date.now() + ttl, url, svg });
      setStatus("waiting");
    } catch {
      setStatus("error");
    }
  }, [locale]);

  const stop = useCallback(() => {
    if (session) fetch(`/api/relay/${session.code}`, { method: "DELETE", keepalive: true }).catch(() => {});
    setSession(null);
    setStatus("off");
  }, [session]);

  // poll for files and tick the countdown
  useEffect(() => {
    if (status !== "waiting" || !session) return;
    const tick = async () => {
      const ms = session.expiresAt - Date.now();
      setLeft(Math.max(0, Math.ceil(ms / 1000)));
      if (ms <= 0) { setStatus("expired"); return; }
      if (busy.current) return;
      busy.current = true;
      try {
        const r = await fetch(`/api/relay/${session.code}`, { cache: "no-store" });
        if (r.status === 404) { setStatus("expired"); return; }
        const { files } = (await r.json()) as { files: { id: string; name: string; type: string }[] };
        const got: File[] = [];
        for (const f of files) {
          const d = await fetch(`/api/relay/${session.code}/${f.id}`, { cache: "no-store" });
          if (d.ok) got.push(new File([await d.blob()], f.name, { type: f.type }));
        }
        if (got.length) { setReceived((c) => [...c, ...got.map((f) => f.name)]); cb.current(got); }
      } catch { /* try again on the next tick */ } finally {
        busy.current = false;
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => clearInterval(id);
  }, [status, session]);

  // close the session when leaving the page
  useEffect(() => () => { if (session) navigator.sendBeacon?.(`/api/relay/${session.code}?end=1`); }, [session]);

  if (!desktop) return null;

  if (status === "off" || status === "starting" || status === "error")
    return (
      <div className={compact ? "" : "mt-4"}>
        <button type="button" onClick={start} disabled={status === "starting"} data-testid="relay-start"
          className="inline-flex items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-5 py-3 font-semibold hover:border-heart hover:text-heart-deep dark:hover:text-coral disabled:opacity-60">
          {status === "starting" ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Smartphone className="size-5" aria-hidden />}
          {t("button")}
        </button>
        {status === "error" && <p role="alert" className="mt-2 text-sm font-medium text-heart-deep dark:text-coral">{t("error")}</p>}
      </div>
    );

  const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, "0");
  return (
    <section aria-labelledby="relay-h" data-testid="relay-panel"
      className="mt-4 rounded-[24px] border-2 border-heart/40 bg-white/80 dark:bg-night-2/80 p-5 sm:p-6 text-start">
      <div className="flex items-start gap-3">
        <QrCode className="size-6 shrink-0 text-heart" aria-hidden />
        <h3 id="relay-h" className="flex-1 font-display text-xl font-semibold">{t("title")}</h3>
        <button type="button" onClick={stop} aria-label={t("close")} title={t("close")} className="size-9 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {status === "expired" ? (
        <div className="mt-4">
          <p>{t("expired")}</p>
          <button type="button" onClick={start} className="mt-3 inline-flex items-center gap-2 rounded-full hero-wash text-white px-5 py-3 font-semibold">
            <RefreshCw className="size-4" aria-hidden /> {t("renew")}
          </button>
        </div>
      ) : session && (
        <div className="mt-4 flex flex-col sm:flex-row gap-5 items-center sm:items-start">
          <div className="size-44 shrink-0 rounded-2xl bg-white p-2 shadow-[0_10px_30px_-12px_rgba(255,45,70,0.5)] [&_svg]:size-full"
            role="img" aria-label={t("qrAlt")} dangerouslySetInnerHTML={{ __html: session.svg }} />
          <div className="min-w-0 flex-1">
            <ol className="list-decimal ps-5 space-y-1 text-ink/85 dark:text-white/80">
              <li>{t("step1")}</li><li>{t("step2")}</li><li>{t("step3")}</li>
            </ol>
            <p className="mt-3 text-sm text-ink/70 dark:text-white/65">{t("orOpen")}</p>
            <a href={session.url} target="_blank" rel="noopener" data-testid="relay-link" className="block truncate text-sm font-medium text-heart-deep dark:text-coral underline underline-offset-2" dir="ltr">{session.url}</a>
            <p className="mt-3 inline-flex items-center gap-2 text-sm" role="status">
              <span className="relative flex size-2.5"><span className="absolute inset-0 animate-ping rounded-full bg-heart/60" /><span className="relative size-2.5 rounded-full bg-heart" /></span>
              {t("waiting", { time: `${mm}:${ss}` })}
            </p>
            {received.length > 0 && (
              <p className="mt-2 text-sm font-semibold" aria-live="polite" data-testid="relay-received">{t("received", { count: received.length, name: received[received.length - 1] })}</p>
            )}
            <p className="mt-3 text-xs text-ink/60 dark:text-white/55">{t("privacy")}</p>
          </div>
        </div>
      )}
    </section>
  );
}
