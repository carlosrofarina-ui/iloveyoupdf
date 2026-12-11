"use client";
import { useCallback, useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Download, FileText, Folder, FolderPlus, Search, Trash2, UploadCloud } from "lucide-react";
import { fmtBytes, input, secondary } from "./useMe";

interface FileRow { id: string; name: string; size: number; tool: string | null; folderId: string | null; createdAt: string; snippet: string | null }
interface Data { files: FileRow[]; folders: { id: string; name: string }[]; usage: number; quota: number; cloud: { enabled: string[]; connected: string[] } }
const json = { "content-type": "application/json" };

export function FilesBrowser() {
  const t = useTranslations("history");
  const fmt = useFormatter();
  const [data, setData] = useState<Data | null>(null);
  const [q, setQ] = useState("");
  const [folder, setFolder] = useState<string>("");
  const [newFolder, setNewFolder] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (folder) p.set("folder", folder);
    const r = await fetch(`/api/history?${p}`, { cache: "no-store" });
    if (r.ok) setData(await r.json());
  }, [q, folder]);

  useEffect(() => {
    const id = setTimeout(load, 200);
    return () => clearTimeout(id);
  }, [load]);

  const remove = async (f: FileRow) => {
    if (!confirm(t("confirmDelete", { name: f.name }))) return;
    await fetch(`/api/history/${f.id}`, { method: "DELETE" });
    load();
  };
  const move = async (f: FileRow, folderId: string) => {
    await fetch(`/api/history/${f.id}`, { method: "PATCH", headers: json, body: JSON.stringify({ folderId: folderId || null }) });
    load();
  };
  const addFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolder.trim()) return;
    await fetch("/api/history/folders", { method: "POST", headers: json, body: JSON.stringify({ name: newFolder }) });
    setNewFolder("");
    load();
  };
  const dropFolder = async (id: string) => {
    await fetch(`/api/history/folders/${id}`, { method: "DELETE" });
    if (folder === id) setFolder("");
    load();
  };
  const exportTo = async (f: FileRow, provider: string) => {
    const r = await fetch(`/api/cloud/${provider}/export`, { method: "POST", headers: json, body: JSON.stringify({ fileId: f.id }) });
    if (r.status === 409) return window.location.assign(`/api/cloud/${provider}/connect`);
    setNotice(r.ok ? t("exported", { provider: t(`providers.${provider}`) }) : t("failed"));
  };

  const pct = data ? Math.min(100, (data.usage / data.quota) * 100) : 0;
  const tab = (active: boolean) => `w-full flex items-center gap-2 rounded-xl px-3 py-2 text-start text-sm font-medium ${active ? "bg-heart/10 text-heart-deep dark:text-coral" : "hover:bg-ink/5 dark:hover:bg-white/5"}`;

  return (
    <div className="mt-8 grid gap-8 md:grid-cols-[15rem_1fr]">
      <aside aria-label={t("title")} className="grid content-start gap-1">
        <button type="button" className={tab(folder === "")} onClick={() => setFolder("")}><FileText className="size-4" aria-hidden />{t("all")}</button>
        <button type="button" className={tab(folder === "none")} onClick={() => setFolder("none")}><FileText className="size-4 opacity-50" aria-hidden />{t("unfiled")}</button>
        {data?.folders.map((f) => (
          <div key={f.id} className="group flex items-center">
            <button type="button" className={tab(folder === f.id)} onClick={() => setFolder(f.id)}><Folder className="size-4" aria-hidden /><span className="truncate">{f.name}</span></button>
            <button type="button" aria-label={t("deleteFolder", { name: f.name })} onClick={() => dropFolder(f.id)} className="p-2 opacity-60 hover:opacity-100"><Trash2 className="size-4" aria-hidden /></button>
          </div>
        ))}
        <form onSubmit={addFolder} className="mt-3 flex gap-2">
          <label className="sr-only" htmlFor="new-folder">{t("folderName")}</label>
          <input id="new-folder" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder={t("newFolder")} className={`${input} !mt-0 h-10 text-sm`} maxLength={80} />
          <button type="submit" aria-label={t("newFolder")} className="shrink-0 size-10 grid place-items-center rounded-xl hero-wash text-white"><FolderPlus className="size-4" aria-hidden /></button>
        </form>
        {data && (
          <div className="mt-6 text-sm">
            <div className="h-2 rounded-full bg-ink/10 dark:bg-white/10 overflow-hidden" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={t("usage", { used: fmtBytes(data.usage), quota: fmtBytes(data.quota) })}>
              <div className="h-full hero-wash" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-ink/70 dark:text-white/65">{t("usage", { used: fmtBytes(data.usage), quota: fmtBytes(data.quota) })}</p>
          </div>
        )}
      </aside>

      <section>
        <label className="relative block">
          <span className="sr-only">{t("search")}</span>
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 size-5 text-ink/50 dark:text-white/50" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} className={`${input} !mt-0 ps-12`} data-testid="files-search" />
        </label>
        {notice && <p role="status" className="mt-4 text-sm font-medium">{notice}</p>}
        {data && !data.files.length && (
          <p className="mt-10 text-ink/70 dark:text-white/65">{q.trim() ? t("noResults", { q: q.trim() }) : t("empty")}</p>
        )}
        <ul className="mt-6 grid gap-3" data-testid="files-list">
          {data?.files.map((f) => (
            <li key={f.id} className="glass rounded-2xl p-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-0 flex-1">
                <p className="font-semibold truncate">{f.name}</p>
                <p className="text-sm text-ink/65 dark:text-white/60">{fmtBytes(f.size)} · {fmt.dateTime(new Date(f.createdAt), { dateStyle: "medium", timeStyle: "short" })}</p>
                {f.snippet && <p className="mt-1 text-sm text-ink/75 dark:text-white/70 line-clamp-2">{f.snippet}</p>}
              </div>
              <select aria-label={t("moveTo", { name: f.name })} value={f.folderId ?? ""} onChange={(e) => move(f, e.target.value)}
                className="h-10 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent dark:bg-night px-2 text-sm">
                <option value="">{t("unfiled")}</option>
                {data.folders.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              {data.cloud.enabled.map((p) => (
                <button key={p} type="button" className={`${secondary} !py-2 text-sm`} onClick={() => exportTo(f, p)}>
                  <UploadCloud className="size-4" aria-hidden />{t(data.cloud.connected.includes(p) ? "exportTo" : "connect", { provider: t(`providers.${p}`) })}
                </button>
              ))}
              <a href={`/api/history/${f.id}`} download={f.name} aria-label={t("download", { name: f.name })} className="size-10 grid place-items-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10"><Download className="size-5" aria-hidden /></a>
              <button type="button" aria-label={t("delete", { name: f.name })} onClick={() => remove(f)} className="size-10 grid place-items-center rounded-full hover:bg-heart/10 text-heart-deep dark:text-coral"><Trash2 className="size-5" aria-hidden /></button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
