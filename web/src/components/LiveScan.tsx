"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, MonitorSmartphone, RefreshCw, Smartphone, Wifi, WifiOff, X } from "lucide-react";

type Status = "off" | "starting" | "live" | "ended" | "expired" | "error";
type Session = { code: string; host: string; url: string; svg: string; maxAt: number };
const IDLE_MS = 15 * 60 * 1000;

/**
 * Desktop: "Escanear com o celular". Opens a live session (QR → phone), listens over SSE and hands
 * each page to `onPage` the moment it arrives, in the order it was shot.
 */
export function LiveScan({ onPage }: { onPage: (file: File) => Promise<void> | void }) {
  const t = useTranslations("live");
  const locale = useLocale();
  const [desktop, setDesktop] = useState(false);
  const [status, setStatus] = useState<Status>("off");
  const [s, setS] = useState<Session | null>(null);
  const [phone, setPhone] = useState(false);
  const [link, setLink] = useState(true); // event stream connected
  const [progress, setProgress] = useState<{ n: number; total: number } | null>(null);
  const [count, setCount] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [left, setLeft] = useState(0);
  const [announce, setAnnounce] = useState("");
  const cb = useRef(onPage);
  cb.current = onPage;

  useEffect(() => setDesktop(!matchMedia("(pointer: coarse)").matches), []);

  const start = useCallback(async () => {
    setStatus("starting");
    setCount(0); setPhone(false); setProgress(null);
    try {
      const r = await fetch("/api/live", { method: "POST" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { code: string; host: string; secret: string; expiresAt: number };
      const url = `${location.origin}/${locale}/live/${j.code}#${j.secret}`;
      const QR = await import("qrcode");
      const svg = await QR.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#1B2539", light: "#ffffff" } });
      setS({ code: j.code, host: j.host, url, svg, maxAt: j.expiresAt - IDLE_MS + 60 * 60 * 1000 });
      setExpiresAt(j.expiresAt);
      setStatus("live");
    } catch {
      setStatus("error");
    }
  }, [locale]);

  const stop = useCallback((finished = false) => {
    if (s) fetch(`/api/live/${s.code}${finished ? "?finished=1" : ""}`, { method: "DELETE", headers: { "X-Live-Host": s.host }, keepalive: true }).catch(() => {});
    setS(null);
    setStatus("off");
  }, [s]);

  // the event stream: pages, phone presence, progress, end
  useEffect(() => {
    if (status !== "live" || !s) return;
    const fetched = new Set<string>();
    let chain = Promise.resolve();
    let n = 0;
    const bump = () => setExpiresAt(Math.min(Date.now() + IDLE_MS, s.maxAt));
    const take = (id: string) => {
      if (fetched.has(id)) return;
      fetched.add(id);
      // fetch in parallel, hand over strictly in order
      const got = fetch(`/api/live/${s.code}/pages/${id}`, { headers: { "X-Live-Host": s.host }, cache: "no-store" })
        .then(async (r) => (r.ok ? new File([await r.blob()], `scan-${String(++n).padStart(2, "0")}.jpg`, { type: r.headers.get("content-type") ?? "image/jpeg" }) : null))
        .catch(() => null);
      chain = chain.then(async () => {
        const f = await got;
        if (!f) { fetched.delete(id); return; }
        await cb.current(f);
        setCount((c) => { setAnnounce(t("arrived", { n: c + 1 })); return c + 1; });
      });
    };
    const es = new EventSource(`/api/live/${s.code}/events?h=${encodeURIComponent(s.host)}`);
    const on = <T,>(type: string, fn: (d: T) => void) => es.addEventListener(type, (e) => fn(JSON.parse((e as MessageEvent).data) as T));
    on<{ expiresAt: number; phone: boolean; pages: { id: string }[] }>("hello", (d) => {
      setLink(true); setPhone(d.phone); setExpiresAt(d.expiresAt);
      d.pages.forEach((p) => take(p.id));
    });
    on<{ page: { id: string } }>("page", (d) => { bump(); take(d.page.id); });
    on<{ connected: boolean }>("phone", (d) => { setPhone(d.connected); if (d.connected) bump(); else setProgress(null); });
    on<{ n: number; total: number }>("progress", (d) => { bump(); setProgress(d.n >= d.total ? null : d); });
    on<{ reason: string }>("end", (d) => { es.close(); setStatus(d.reason === "expired" ? "expired" : "ended"); });
    es.onopen = () => setLink(true);
    es.onerror = () => {
      setLink(false);
      // a refused reconnect (404/403) closes the stream for good: the session is gone
      if (es.readyState === EventSource.CLOSED) setStatus((st) => (st === "live" ? "expired" : st));
    };
    return () => es.close();
  }, [status, s, t]);

  // countdown
  useEffect(() => {
    if (status !== "live") return;
    const tick = () => {
      const ms = expiresAt - Date.now();
      setLeft(Math.max(0, Math.ceil(ms / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [status, expiresAt]);

  useEffect(() => () => { if (s) navigator.sendBeacon?.(`/api/live/${s.code}?end=1&h=${encodeURIComponent(s.host)}`); }, [s]);

  if (!desktop) return null;

  if (status === "off" || status === "starting" || status === "error")
    return (
      <div>
        <button type="button" onClick={start} disabled={status === "starting"} data-testid="live-start"
          className="inline-flex items-center gap-2 rounded-full border-2 border-heart/60 px-5 py-3 font-semibold text-heart-deep dark:text-coral hover:bg-blush dark:hover:bg-night-2 disabled:opacity-60">
          {status === "starting" ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <MonitorSmartphone className="size-5" aria-hidden />}
          {t("button")}
        </button>
        {status === "error" && <p role="alert" className="mt-2 text-sm font-medium text-heart-deep dark:text-coral">{t("error")}</p>}
      </div>
    );

  const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, "0");
  const state = !link ? "reconnecting" : progress ? "sending" : phone ? "connected" : "waiting";
  return (
    <section aria-labelledby="live-h" data-testid="live-panel"
      className="w-full mt-4 rounded-[24px] border-2 border-heart/40 bg-white/85 dark:bg-night-2/85 p-5 sm:p-6 text-start">
      <div className="flex items-start gap-3">
        <span className="size-10 shrink-0 grid place-items-center rounded-xl hero-wash text-white"><MonitorSmartphone className="size-5" aria-hidden /></span>
        <div className="flex-1 min-w-0">
          <h3 id="live-h" className="font-display text-xl font-semibold">{t("title")}</h3>
          <p className="text-sm text-ink/70 dark:text-white/65">{t("subtitle")}</p>
        </div>
        <button type="button" onClick={() => stop()} aria-label={t("end")} title={t("end")} className="size-9 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night">
          <X className="size-4" aria-hidden />
        </button>
      </div>

      {status === "ended" || status === "expired" ? (
        <div className="mt-4" role="status">
          <p className="font-medium">{status === "expired" ? t("expired") : t("ended")}</p>
          {count > 0 && <p className="text-sm text-ink/70 dark:text-white/65">{t("keepEditing", { count })}</p>}
          <button type="button" onClick={start} className="mt-3 inline-flex items-center gap-2 rounded-full hero-wash text-white px-5 py-3 font-semibold">
            <RefreshCw className="size-4" aria-hidden /> {t("restart")}
          </button>
        </div>
      ) : s && (
        <div className="mt-5 flex flex-col sm:flex-row gap-6 items-center sm:items-start">
          <div className="relative size-48 shrink-0 rounded-2xl bg-white p-2 shadow-[0_14px_40px_-14px_rgba(255,45,70,0.55)] [&_svg]:size-full"
            role="img" aria-label={t("qrAlt")} data-testid="live-qr" dangerouslySetInnerHTML={{ __html: s.svg }} />
          <div className="min-w-0 flex-1 space-y-3">
            <ol className="list-decimal ps-5 space-y-1 text-ink/85 dark:text-white/80">
              <li>{t("step1")}</li><li>{t("step2")}</li><li>{t("step3")}</li>
            </ol>
            <p className="text-sm text-ink/70 dark:text-white/65">{t("orOpen")}{" "}
              <a href={s.url} target="_blank" rel="noopener" data-testid="live-link" className="break-all font-medium text-heart-deep dark:text-coral underline underline-offset-2" dir="ltr">{s.url.split("#")[0]}</a>
            </p>
            <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite" data-testid="live-state" data-state={state}>
              <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${state === "reconnecting" ? "bg-ink/10 dark:bg-white/10" : phone ? "bg-heart text-white" : "bg-blush text-heart-deep dark:bg-night dark:text-coral"}`}>
                {state === "reconnecting" ? <WifiOff className="size-4" aria-hidden />
                  : phone ? <Smartphone className="size-4" aria-hidden />
                  : <span className="relative flex size-2.5"><span className="absolute inset-0 animate-ping rounded-full bg-heart/60" /><span className="relative size-2.5 rounded-full bg-heart" /></span>}
                {state === "reconnecting" ? t("reconnecting") : state === "sending" ? t("sending", { n: progress!.n + 1, total: progress!.total }) : phone ? t("connected") : t("waiting")}
              </span>
              {state === "sending" && <Wifi className="size-4 text-heart animate-pulse" aria-hidden />}
              <span className="text-sm tabular-nums text-ink/70 dark:text-white/65">{t("expiresIn", { time: `${mm}:${ss}` })}</span>
            </div>
            <p className="text-sm font-semibold" data-testid="live-count">{t("received", { count })}</p>
            <p className="sr-only" aria-live="assertive">{announce}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => stop(true)} data-testid="live-finish" className="inline-flex items-center gap-2 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-5 py-2.5 text-sm font-semibold">
                {t("finish")}
              </button>
            </div>
            <p className="text-xs text-ink/60 dark:text-white/55">{t("privacy")}</p>
          </div>
        </div>
      )}
    </section>
  );
}
