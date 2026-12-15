"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Camera, Check, Clock, ImagePlus, Loader2, RefreshCw, TimerOff, WifiOff } from "lucide-react";
import { autoQuad, loadImage, render, toJpeg, MAX_SIDE } from "@/lib/scan/browser";
import { LiveQueue, type QueueItem } from "@/lib/live/queue";

type Shot = { key: string; thumb: string };
type Phase = "checking" | "ready" | "invalid" | "ended";

/**
 * Phone: opened from the computer's QR (`/live/{code}#{secret}`). Every photo is straightened and
 * cropped here (the same edge detection as the scanner) and goes to the computer at once; a queue
 * keeps the order and resends when the network comes back.
 */
export function LivePhone({ code }: { code: string }) {
  const t = useTranslations("live");
  const [phase, setPhase] = useState<Phase>("checking");
  const [shots, setShots] = useState<Shot[]>([]);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [retrying, setRetrying] = useState(false);
  const [working, setWorking] = useState(0);
  const secret = useRef("");
  const queue = useRef<LiveQueue | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  useEffect(() => {
    secret.current = decodeURIComponent(location.hash.slice(1));
    // keep the secret out of the address bar (and of screenshots / shared links)
    history.replaceState(null, "", location.pathname);
    fetch(`/api/live/${code}`, { headers: { "X-Live-Secret": secret.current }, cache: "no-store" })
      .then((r) => setPhase(r.ok ? "ready" : "invalid"))
      .catch(() => setPhase("invalid"));
    queue.current = new LiveQueue({
      url: `/api/live/${code}/pages`,
      secret: secret.current,
      onChange: (list, fatal, retry) => { setItems(list); setRetrying(retry); if (fatal) setPhase("ended"); },
    });
    const online = () => queue.current?.nudge();
    addEventListener("online", online);
    return () => removeEventListener("online", online);
  }, [code]);

  // presence + "sending n/total" for the computer; also notices the session ending
  const pending = items.filter((i) => i.state === "queued" || i.state === "sending").length;
  const batch = useRef({ base: 0 });
  if (pending === 0) batch.current.base = items.length;
  const total = items.length - batch.current.base;
  const n = total - pending;
  useEffect(() => {
    if (phase !== "ready") return;
    const beat = () => fetch(`/api/live/${code}/ping`, {
      method: "POST",
      headers: { "X-Live-Secret": secret.current, "Content-Type": "application/json" },
      body: JSON.stringify(pending > 0 ? { n, total } : {}),
    }).then((r) => { if (r.status === 404 || r.status === 403) setPhase("ended"); }).catch(() => {});
    beat();
    const id = setInterval(beat, 10_000);
    return () => clearInterval(id);
  }, [phase, code, pending, n, total]);

  const addFiles = async (files: FileList) => {
    const list = Array.from(files);
    setWorking((w) => w + list.length);
    for (const f of list) {
      try {
        const src = await loadImage(f);
        const page = render(src, autoQuad(src), "original", MAX_SIDE);
        const jpeg = await toJpeg(page, 0.88);
        const blob = new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: "image/jpeg" });
        const thumbC = render(src, autoQuad(src), "original", 320);
        const thumb = await new Promise<string>((res) => thumbC.toBlob((b) => res(URL.createObjectURL(b!)), "image/jpeg", 0.7));
        const key = queue.current!.add(blob);
        setShots((cur) => [...cur, { key, thumb }]);
      } catch { /* not an image: skipped */ } finally {
        setWorking((w) => w - 1);
      }
    }
  };

  if (phase === "checking") return <div className="mt-10 grid place-items-center h-40"><Loader2 className="size-8 animate-spin text-heart" aria-hidden /></div>;
  if (phase === "invalid" || (phase === "ended" && shots.length === 0))
    return (
      <div className="mt-8 rounded-[24px] bg-blush/70 dark:bg-night-2 p-6 flex gap-4 items-start" role="alert" data-testid="live-phone-invalid">
        <TimerOff className="size-7 text-heart shrink-0" aria-hidden />
        <div><p className="font-display text-xl font-semibold">{phase === "ended" ? t("phone.ended") : t("phone.invalid")}</p><p className="mt-1 text-ink/75 dark:text-white/70">{t("phone.invalidDesc")}</p></div>
      </div>
    );

  const state = (k: string) => items.find((i) => i.key === k)?.state ?? "queued";
  const sent = items.filter((i) => i.state === "sent").length;
  return (
    <div className="mt-8 pb-16">
      {phase === "ended" && (
        <p role="alert" className="mb-5 rounded-2xl bg-blush text-heart-deep px-4 py-3 font-medium flex items-center gap-2"><TimerOff className="size-5" aria-hidden />{t("phone.ended")}</p>
      )}
      <div className="rounded-[28px] border-2 border-dashed border-ink/20 dark:border-white/25 p-6">
        <p className="text-ink/80 dark:text-white/75">{t("phone.tip")}</p>
        <div className="mt-5 grid gap-3">
          <button type="button" onClick={() => camera.current?.click()} disabled={phase !== "ready"} data-testid="live-shoot"
            className="inline-flex justify-center items-center gap-3 rounded-full hero-wash text-white px-6 py-5 text-lg font-semibold shadow-lg shadow-heart/30 disabled:opacity-50">
            <Camera className="size-6" aria-hidden /> {t("phone.shoot")}
          </button>
          <button type="button" onClick={() => gallery.current?.click()} disabled={phase !== "ready"}
            className="inline-flex justify-center items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-5 py-3.5 font-semibold disabled:opacity-50">
            <ImagePlus className="size-5" aria-hidden /> {t("phone.gallery")}
          </button>
        </div>
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden data-testid="live-camera-input"
          onChange={(e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = ""; }} />
        <input ref={gallery} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden data-testid="live-gallery-input"
          onChange={(e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = ""; }} />
      </div>

      <div className="mt-5 min-h-6 text-sm font-semibold flex items-center gap-2" role="status" aria-live="polite" data-testid="live-phone-status">
        {retrying ? <><WifiOff className="size-4 text-heart" aria-hidden />{t("phone.retrying")}</>
          : working > 0 ? <><Loader2 className="size-4 animate-spin text-heart" aria-hidden />{t("phone.preparing")}</>
          : pending > 0 ? <><Loader2 className="size-4 animate-spin text-heart" aria-hidden />{t("phone.progress", { n: Math.min(n + 1, total), total })}</>
          : sent > 0 ? <><Check className="size-4 text-heart" aria-hidden />{t("phone.allSent", { count: sent })}</> : null}
        {retrying && <button type="button" onClick={() => queue.current?.nudge()} className="ms-auto inline-flex items-center gap-1 underline"><RefreshCw className="size-3.5" aria-hidden />{t("phone.retryNow")}</button>}
      </div>

      {shots.length > 0 && (
        <ol className="mt-4 grid grid-cols-3 gap-3">
          {shots.map((s, i) => {
            const st = state(s.key);
            return (
              <li key={s.key} className="relative live-arrive" data-testid="live-shot" data-state={st}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.thumb} alt={t("phone.pageAlt", { n: i + 1 })} className="w-full aspect-[3/4] object-cover rounded-xl border-2 border-ink/10 dark:border-white/15 bg-white" />
                <span className="absolute top-1.5 start-1.5 rounded-full bg-night/80 text-white text-xs font-bold px-2 py-0.5 tabular-nums">{i + 1}</span>
                <span className={`absolute bottom-1.5 end-1.5 size-7 grid place-items-center rounded-full text-white ${st === "sent" ? "bg-heart" : st === "failed" ? "bg-night" : "bg-night/70"}`}
                  title={t(`phone.state.${st}`)}>
                  {st === "sent" ? <Check className="size-4" aria-hidden /> : st === "failed" ? <AlertTriangle className="size-4" aria-hidden /> : st === "sending" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Clock className="size-4" aria-hidden />}
                  <span className="sr-only">{t(`phone.state.${st}`)}</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
