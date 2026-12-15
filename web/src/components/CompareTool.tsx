"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronUp, FileUp, Loader2, Minus, Plus, RotateCcw } from "lucide-react";
import { loadPdfjs } from "@/lib/sign/browser";
import { extractPages } from "@/lib/markdown/extract";
import { comparePages, stepHunk, type Comparison, type Segment } from "@/lib/compare";
import { takeHandoff } from "@/lib/handoff";
import { recordOperation } from "@/lib/operations-client";

const KIND_CLS: Record<Segment["kind"], string> = {
  same: "",
  added: "bg-emerald-200/80 text-emerald-950 dark:bg-emerald-900/80 dark:text-emerald-50 rounded-[3px] px-0.5",
  removed: "bg-rose-200/80 text-rose-950 line-through decoration-2 dark:bg-rose-900/80 dark:text-rose-50 rounded-[3px] px-0.5",
  changed: "bg-amber-200/90 text-amber-950 dark:bg-amber-800/80 dark:text-amber-50 rounded-[3px] px-0.5",
};
const DOT: Record<"added" | "removed" | "changed", string> = { added: "bg-emerald-500", removed: "bg-rose-500", changed: "bg-amber-500" };

async function pageTexts(f: File): Promise<string[]> {
  const pages = await extractPages(await loadPdfjs(), new Uint8Array(await f.arrayBuffer()));
  return pages.map((p) => p.items.map((i) => i.str).join(" ").replace(/\s+/g, " ").trim());
}

/** "Comparar PDFs": both documents side by side, scroll and zoom in sync, every difference highlighted and numbered. */
export default function CompareTool() {
  const t = useTranslations("compare");
  const tt = useTranslations("tool");
  const [files, setFiles] = useState<(File | null)[]>([null, null]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cmp, setCmp] = useState<Comparison | null>(null);
  const [active, setActive] = useState(-1);
  const [zoom, setZoom] = useState(1);
  const panes = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const syncing = useRef(false);

  useEffect(() => {
    const handed = takeHandoff().filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (handed.length) setFiles([handed[0] ?? null, handed[1] ?? null]);
  }, []);

  const pick = (i: 0 | 1, f: File | undefined) => {
    if (!f) return;
    if (!(/\.pdf$/i.test(f.name) || f.type === "application/pdf")) return setError(t("onlyPdf"));
    setError(null);
    setFiles((c) => (i === 0 ? [f, c[1]] : [c[0], f]));
  };

  const run = async () => {
    const [a, b] = files;
    if (!a || !b) return setError(tt("needMore", { min: 2 }));
    setBusy(true); setError(null);
    try {
      const [x, y] = await Promise.all([pageTexts(a), pageTexts(b)]);
      if (!x.join("").trim() || !y.join("").trim()) { setError(t("noText")); return; }
      const c = comparePages(x, y);
      setCmp(c); setActive(-1); setZoom(1);
      void recordOperation({ tool: "compare-pdf", fileNames: [a.name, b.name], options: {}, inputSize: a.size + b.size, outputSize: 0, status: "succeeded" });
    } catch {
      setError(t("unreadable"));
    } finally {
      setBusy(false);
    }
  };

  /** Keeps the other pane at the same relative position. */
  const onScroll = (from: 0 | 1) => {
    if (syncing.current) { syncing.current = false; return; }
    const src = panes[from].current, dst = panes[1 - from].current;
    if (!src || !dst) return;
    const ratio = src.scrollTop / Math.max(1, src.scrollHeight - src.clientHeight);
    syncing.current = true;
    dst.scrollTop = ratio * (dst.scrollHeight - dst.clientHeight);
  };

  const go = (dir: 1 | -1) => {
    if (!cmp) return;
    const next = stepHunk(active, cmp.hunks.length, dir);
    setActive(next);
    const h = cmp.hunks[next];
    if (!h) return;
    panes.forEach((p, side) => {
      const root = p.current;
      if (!root) return;
      const el = root.querySelector<HTMLElement>(`[data-hunk="${next}"]`) ?? root.querySelector<HTMLElement>(`[data-page="${side === 0 ? h.leftPage : h.rightPage}"]`);
      if (el) root.scrollTo({ top: el.offsetTop - root.clientHeight / 3, behavior: "smooth" });
    });
    syncing.current = true; // the programmatic scrolls should not fight each other
  };

  useEffect(() => {
    if (!cmp) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
      if (e.key === "n" || e.key === "j") go(1);
      if (e.key === "p" || e.key === "k") go(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  if (!cmp) {
    return (
      <div className="mt-10 flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-2">
          {([0, 1] as const).map((i) => (
            <label key={i} className="glass rounded-[24px] border-2 border-dashed border-ink/25 dark:border-white/25 p-6 text-center cursor-pointer hover:border-heart focus-within:border-heart"
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(i, e.dataTransfer.files[0]); }}>
              <span className="font-display text-sm font-bold uppercase tracking-widest text-heart-deep dark:text-coral">{i === 0 ? t("original") : t("revised")}</span>
              <FileUp className="mx-auto mt-3 size-9 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />
              <span className="mt-2 block font-semibold break-all">{files[i]?.name ?? tt("choose")}</span>
              <input type="file" accept="application/pdf,.pdf" className="sr-only" data-testid={`compare-input-${i}`}
                onChange={(e) => { pick(i, e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          ))}
        </div>
        {error && <p role="alert" className="rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{error}</p>}
        <button type="button" onClick={run} disabled={busy}
          className="btn-glow self-start inline-flex items-center gap-3 rounded-full hero-wash text-white px-8 py-4 text-lg font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)] disabled:opacity-70">
          {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}{t("run")}
        </button>
        <p className="text-sm text-ink/70 dark:text-white/65">{tt("local")}</p>
      </div>
    );
  }

  const total = cmp.hunks.length;
  const names = [files[0]?.name ?? "", files[1]?.name ?? ""];
  return (
    <section className="mt-10 flex flex-col gap-4" aria-labelledby="cmp-h">
      <h2 id="cmp-h" className="sr-only">{t("result")}</h2>
      <div className="glass rounded-[24px] p-4 sm:p-5 flex flex-wrap items-center gap-x-6 gap-y-3 sticky top-2 z-10">
        <p role="status" aria-live="polite" className="font-display text-xl font-extrabold" data-testid="compare-summary">
          {total ? t("summary", { count: total }) : tt("compareSame")}
        </p>
        <ul className="flex flex-wrap gap-4 text-sm" aria-label={t("legend")}>
          {(["added", "removed", "changed"] as const).map((k) => (
            <li key={k} className="inline-flex items-center gap-2">
              <span className={`size-3 rounded-full ${DOT[k]}`} aria-hidden />
              <span>{t(k)}: <b className="tabular-nums">{cmp.summary[k]}</b></span>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2 ms-auto">
          <span className="text-sm tabular-nums" aria-live="polite">{active >= 0 ? t("position", { n: active + 1, total }) : ""}</span>
          <Btn label={t("prev")} onClick={() => go(-1)} disabled={!total}><ChevronUp className="size-4" /></Btn>
          <Btn label={t("next")} onClick={() => go(1)} disabled={!total}><ChevronDown className="size-4" /></Btn>
          <span className="mx-1 h-6 w-px bg-ink/15 dark:bg-white/20" aria-hidden />
          <Btn label={t("zoomOut")} onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.1).toFixed(1)))}><Minus className="size-4" /></Btn>
          <span className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
          <Btn label={t("zoomIn")} onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(1)))}><Plus className="size-4" /></Btn>
        </div>
      </div>
      {active >= 0 && cmp.hunks[active] && (
        <p className="text-sm rounded-2xl bg-blush dark:bg-night-2 px-4 py-2" aria-live="polite">
          <b>{t(cmp.hunks[active].kind)}</b>
          {cmp.hunks[active].removed && <> · <span className="line-through">{cmp.hunks[active].removed.slice(0, 160)}</span></>}
          {cmp.hunks[active].added && <> → <span>{cmp.hunks[active].added.slice(0, 160)}</span></>}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {([0, 1] as const).map((side) => (
          <div key={side} className="min-w-0">
            <p className="mb-2 text-sm font-semibold truncate"><span className="text-heart-deep dark:text-coral">{side === 0 ? t("original") : t("revised")}</span> · {names[side]}</p>
            <div ref={panes[side]} onScroll={() => onScroll(side)} tabIndex={0} role="region" aria-label={side === 0 ? t("original") : t("revised")}
              data-testid={`compare-pane-${side}`}
              className="relative h-[70vh] overflow-auto rounded-[20px] bg-ink/5 dark:bg-black/30 p-3 sm:p-4 outline-none focus-visible:ring-2 focus-visible:ring-heart">
              {(side === 0 ? cmp.left : cmp.right).map((segs, page) => (
                <article key={page} data-page={page} className="mb-4 rounded-xl bg-white text-ink shadow-sm p-5 sm:p-7 dark:bg-night dark:text-white"
                  style={{ fontSize: `${zoom}rem`, lineHeight: 1.7 }}>
                  <p className="mb-2 text-xs font-bold uppercase tracking-widest text-ink/50 dark:text-white/50" style={{ fontSize: "0.7rem" }}>{t("page", { n: page + 1 })}</p>
                  <p className="whitespace-pre-wrap break-words">
                    {segs.length === 0 && <span className="italic text-ink/50 dark:text-white/50">{t("emptyPage")}</span>}
                    {segs.map((s, i) => s.kind === "same" ? <span key={i}>{s.text}</span> : (
                      <mark key={i} data-hunk={s.hunk} className={`${KIND_CLS[s.kind]} ${s.hunk === active ? "ring-2 ring-heart ring-offset-1 dark:ring-offset-night" : ""}`}>
                        <span className="sr-only">[{t(s.kind)}] </span>{s.text}
                      </mark>
                    ))}
                  </p>
                </article>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="text-sm text-ink/70 dark:text-white/65">{t("keys")}</p>
      <button type="button" onClick={() => { setCmp(null); setFiles([null, null]); }} className="self-start inline-flex items-center gap-2 font-semibold underline underline-offset-4">
        <RotateCcw className="size-4" aria-hidden /> {tt("again")}
      </button>
    </section>
  );
}

function Btn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className="size-9 grid place-items-center rounded-full border-2 border-ink/15 dark:border-white/20 hover:border-heart dark:hover:border-coral disabled:opacity-30">
      {children}
    </button>
  );
}
