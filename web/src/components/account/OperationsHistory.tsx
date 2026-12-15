"use client";
import { useCallback, useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, FolderOpen, Loader2, Play, Trash2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { getTool } from "@/lib/tools";
import type { PublicOperation } from "@/lib/account/operations";
import { fmtBytes, secondary } from "./useMe";

interface Page { items: PublicOperation[]; page: number; pages: number; total: number; retentionDays: number }

const STATUS_CLS: Record<PublicOperation["status"], string> = {
  succeeded: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  partial: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  failed: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-100",
};

/** "Histórico": every finished operation, with "continuar" (same tool, same options) and the saved file. */
export function OperationsHistory() {
  const t = useTranslations("ops");
  const tAll = useTranslations();
  const fmt = useFormatter();
  const [data, setData] = useState<Page | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (p: number) => {
    setError(false);
    const r = await fetch(`/api/operations?page=${p}`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return setError(true);
    const body = (await r.json()) as Page;
    // the last item of a page was deleted: go back one page
    if (!body.items.length && body.page > 1) return setPage(body.page - 1);
    setData(body);
  }, []);
  useEffect(() => { void load(page); }, [load, page]);

  const remove = async (id: string) => {
    setBusy(id);
    await fetch(`/api/operations/${id}`, { method: "DELETE" }).catch(() => null);
    setBusy(null);
    void load(page);
  };
  const clearAll = async () => {
    if (!window.confirm(t("confirmClear"))) return;
    setBusy("all");
    await fetch("/api/operations", { method: "DELETE" }).catch(() => null);
    setBusy(null);
    setPage(1);
    void load(1);
  };

  if (error) return <p role="alert" className="mt-8 text-heart-deep dark:text-coral">{t("loadFailed")}</p>;
  if (!data) return <div className="mt-10 grid place-items-center h-32"><Loader2 className="size-7 animate-spin text-heart" aria-hidden /></div>;

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-ink/70 dark:text-white/65">{t("retention", { days: data.retentionDays })}</p>
        {data.total > 0 && (
          <button type="button" onClick={clearAll} disabled={busy === "all"} className={`${secondary} !py-2 text-sm ms-auto`} data-testid="ops-clear">
            <Trash2 className="size-4" aria-hidden /> {t("clear")}
          </button>
        )}
      </div>
      {data.total === 0 ? (
        <div className="mt-8 glass rounded-[24px] p-8 text-center">
          <p className="font-display text-2xl font-semibold">{t("empty")}</p>
          <Link href="/" className="mt-3 inline-block font-semibold underline underline-offset-4">{t("browse")}</Link>
        </div>
      ) : (
        <ol className="mt-5 flex flex-col gap-3" data-testid="ops-list">
          {data.items.map((op) => {
            const tool = getTool(op.tool);
            const name = tool ? tAll(`tools.${op.tool}.name`) : op.tool;
            return (
              <li key={op.id} className="glass rounded-[20px] p-4 sm:p-5 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-bold">{name}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLS[op.status]}`}>{t(`status.${op.status}`)}</span>
                  </div>
                  <p className="mt-1 truncate text-sm" title={op.fileNames.join(", ")}>
                    {op.fileNames.length > 1 ? t("files", { first: op.fileNames[0], count: op.fileNames.length - 1 }) : op.fileNames[0]}
                  </p>
                  <p className="mt-0.5 text-sm text-ink/65 dark:text-white/60">
                    <time dateTime={op.createdAt}>{fmt.dateTime(new Date(op.createdAt), { dateStyle: "medium", timeStyle: "short" })}</time>
                    {op.inputSize > 0 && <> · {fmtBytes(op.inputSize)}{op.outputSize > 0 && <> → {fmtBytes(op.outputSize)}</>}</>}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {tool && (
                    <Link href={{ pathname: `/${op.tool}`, query: { resume: op.id } }} className={`${secondary} !py-2 text-sm`}>
                      <Play className="size-4" aria-hidden /> {t("continue")}
                    </Link>
                  )}
                  {op.fileId && (
                    <Link href="/files" className={`${secondary} !py-2 text-sm`}>
                      <FolderOpen className="size-4" aria-hidden /> {t("inMyFiles")}
                    </Link>
                  )}
                  <button type="button" onClick={() => remove(op.id)} disabled={busy === op.id} aria-label={t("delete", { name })} title={t("delete", { name })}
                    className="size-10 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night-2 disabled:opacity-40">
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {data.pages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-4" aria-label={t("pagination")}>
          <button type="button" className={`${secondary} !py-2`} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden /> {t("prev")}
          </button>
          <span className="tabular-nums text-sm">{t("pageOf", { page: data.page, pages: data.pages })}</span>
          <button type="button" className={`${secondary} !py-2`} disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>
            {t("next")} <ChevronRight className="size-4 rtl:rotate-180" aria-hidden />
          </button>
        </nav>
      )}
    </div>
  );
}
