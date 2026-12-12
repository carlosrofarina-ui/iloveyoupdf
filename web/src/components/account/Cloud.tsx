"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronLeft, File as FileIcon, Folder, Link2Off, Loader2, UploadCloud, X } from "lucide-react";
import { loadMe, secondary, useMe, type Provider } from "./useMe";

/**
 * Google Drive / Dropbox buttons. Everything here renders nothing unless the provider is configured
 * on the server (and the user is signed in), so the site looks exactly as before without credentials.
 */

const here = () => window.location.pathname + window.location.search;
export const connectUrl = (p: Provider) => `/api/cloud/${p}/connect?next=${encodeURIComponent(here())}`;
const small = `${secondary} !py-2 text-sm`;

function DriveMark({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 87.3 78" className={className} aria-hidden>
      <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3L27.5 53H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066da" />
      <path d="M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3L1.2 48.5A9.06 9.06 0 0 0 0 53h27.5z" fill="#00ac47" />
      <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.5z" fill="#ea4335" />
      <path d="M43.65 25 57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d" />
      <path d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc" />
      <path d="M73.4 26.5 60.7 4.5c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00" />
    </svg>
  );
}
function DropboxMark({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 43 40" className={className} aria-hidden>
      <path fill="#0061FF" d="M12.5 0 0 8.1l8.7 7L21.3 7.3zM0 22l12.5 8.1 8.8-7.3-12.6-7.8zm21.3.8 8.8 7.3L42.6 22l-8.7-7zm21.3-14.7L30.1 0l-8.8 7.3 12.6 7.8zM21.4 24.4l-8.9 7.3-3.8-2.5v2.8l12.7 7.6 12.7-7.6v-2.8l-3.8 2.5z" />
    </svg>
  );
}
export const ProviderMark = ({ p, className }: { p: Provider; className?: string }) => (p === "gdrive" ? <DriveMark className={className} /> : <DropboxMark className={className} />);

/** One-shot notice after returning from the provider's consent screen (?cloud=connected:gdrive). */
export function useCloudReturn(): string | null {
  const t = useTranslations("cloud");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const u = new URL(window.location.href);
    const v = u.searchParams.get("cloud");
    if (!v) return;
    const [status, p] = v.split(":");
    if ((p === "gdrive" || p === "dropbox") && ["connected", "denied", "failed"].includes(status)) {
      setMsg(t(status as "connected", { provider: t(`providers.${p}`) }));
      loadMe(true);
    }
    u.searchParams.delete("cloud");
    window.history.replaceState(null, "", u.pathname + u.search + u.hash);
  }, [t]);
  return msg;
}

/** "Salvar no Drive/Dropbox" for a tool result (blob URL) or a "Meus arquivos" entry (fileId). */
export function CloudSave({ url, fileId, name }: { url?: string; fileId?: string; name: string }) {
  const t = useTranslations("cloud");
  const me = useMe();
  const [state, setState] = useState<Record<string, "busy" | "done" | "error" | "too_large">>({});
  if (!me?.user || !me.cloud.enabled.length) return null;

  const save = async (p: Provider) => {
    if (!me.cloud.connected.includes(p)) return window.location.assign(connectUrl(p));
    setState((s) => ({ ...s, [p]: "busy" }));
    try {
      let r: Response;
      if (fileId) {
        r = await fetch(`/api/cloud/${p}/export`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileId }) });
      } else {
        const blob = await (await fetch(url!)).blob();
        const form = new FormData();
        form.append("file", new File([blob], name, { type: blob.type }));
        r = await fetch(`/api/cloud/${p}/export`, { method: "POST", body: form });
      }
      if (r.status === 409) return window.location.assign(connectUrl(p));
      setState((s) => ({ ...s, [p]: r.ok ? "done" : r.status === 413 ? "too_large" : "error" }));
    } catch {
      setState((s) => ({ ...s, [p]: "error" }));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="cloud-save">
      {me.cloud.enabled.map((p) => {
        const st = state[p];
        const label = t(`providers.${p}`);
        return (
          <span key={p} className="inline-flex items-center gap-2">
            <button type="button" className={small} disabled={st === "busy" || st === "done"} onClick={() => save(p)}>
              {st === "busy" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ProviderMark p={p} />}
              {st === "done" ? t("saved", { provider: label }) : st === "busy" ? t("saving") : t("saveTo", { provider: label })}
            </button>
            {(st === "error" || st === "too_large") && <span role="alert" className="text-sm text-heart-deep dark:text-coral">{st === "too_large" ? t("tooLarge") : t("failed", { provider: label })}</span>}
          </span>
        );
      })}
    </div>
  );
}

declare global {
  interface Window {
    gapi?: { load: (lib: string, cb: () => void) => void };
    google?: { picker: GooglePicker };
  }
}
interface GooglePicker {
  PickerBuilder: new () => {
    addView: (v: unknown) => GooglePickerBuilder; [k: string]: unknown;
  };
  DocsView: new (id?: unknown) => { setMimeTypes: (m: string) => unknown; setIncludeFolders: (b: boolean) => unknown };
  ViewId: Record<string, unknown>;
  Action: { PICKED: string; CANCEL: string };
}
type GooglePickerBuilder = Record<string, (...a: unknown[]) => GooglePickerBuilder> & { build: () => { setVisible: (b: boolean) => void } };

let gapiReady: Promise<void> | null = null;
function loadGooglePicker(): Promise<void> {
  gapiReady ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://apis.google.com/js/api.js";
    s.async = true;
    s.onload = () => window.gapi!.load("picker", () => resolve());
    s.onerror = () => { gapiReady = null; reject(new Error("gapi")); };
    document.head.appendChild(s);
  });
  return gapiReady;
}

/** Opens the Google Picker (it grants drive.file access to the picked files only). */
async function pickFromDrive(accept: string | undefined, locale: string): Promise<string | null> {
  const r = await fetch("/api/cloud/gdrive/picker", { cache: "no-store" });
  if (r.status === 409) { window.location.assign(connectUrl("gdrive")); return null; }
  if (!r.ok) throw new Error("picker");
  const { token, apiKey, appId } = (await r.json()) as { token: string; apiKey: string; appId: string };
  await loadGooglePicker();
  const gp = window.google!.picker;
  const view = new gp.DocsView(gp.ViewId.DOCS);
  view.setIncludeFolders(true);
  const mimes = (accept ?? "").split(",").map((s) => s.trim()).filter((s) => s.includes("/"));
  if (mimes.length) view.setMimeTypes(mimes.join(","));
  return new Promise((resolve) => {
    const picker = (new gp.PickerBuilder() as unknown as GooglePickerBuilder)
      .addView(view).setOAuthToken(token).setDeveloperKey(apiKey).setAppId(appId).setLocale(locale)
      .setCallback((d: unknown) => {
        const data = d as { action: string; docs?: { id: string }[] };
        if (data.action === gp.Action.PICKED) resolve(data.docs?.[0]?.id ?? null);
        else if (data.action === gp.Action.CANCEL) resolve(null);
      })
      .build();
    picker.setVisible(true);
  });
}

interface Entry { id: string; name: string; folder: boolean; size?: number }

/** Our own small picker for Dropbox (folder browsing through /api/cloud/dropbox/list). */
function DropboxPicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const t = useTranslations("cloud");
  const [path, setPath] = useState<string[]>([""]);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  const cur = path[path.length - 1];

  useEffect(() => { dlg.current?.showModal(); }, []);
  useEffect(() => {
    let live = true;
    setEntries(null); setError(false);
    fetch(`/api/cloud/dropbox/list?path=${encodeURIComponent(cur)}`, { cache: "no-store" }).then(async (r) => {
      if (!live) return;
      if (r.status === 409) return window.location.assign(connectUrl("dropbox"));
      if (!r.ok) return setError(true);
      setEntries((await r.json()).entries);
    }).catch(() => live && setError(true));
    return () => { live = false; };
  }, [cur]);

  return (
    <dialog ref={dlg} onClose={onClose} className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-[28px] p-0 bg-white dark:bg-night text-ink dark:text-white backdrop:bg-ink/50 backdrop:backdrop-blur-sm" aria-labelledby="dbx-title" data-testid="dropbox-picker">
      <div className="flex items-center gap-3 px-5 py-4 border-b border-ink/10 dark:border-white/10">
        <DropboxMark className="size-6" />
        <h2 id="dbx-title" className="font-display text-lg font-bold flex-1">{t("pickTitle", { provider: t("providers.dropbox") })}</h2>
        <button type="button" onClick={() => dlg.current?.close()} aria-label={t("close")} className="size-9 grid place-items-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10"><X className="size-5" aria-hidden /></button>
      </div>
      <div className="px-3 py-3 max-h-[60vh] overflow-y-auto">
        {path.length > 1 && (
          <button type="button" onClick={() => setPath((p) => p.slice(0, -1))} className="flex items-center gap-2 px-3 py-2 text-sm font-semibold rounded-xl hover:bg-ink/5 dark:hover:bg-white/5">
            <ChevronLeft className="size-4" aria-hidden />{t("up")}
          </button>
        )}
        {!entries && !error && <Loader2 className="mx-auto my-8 size-6 animate-spin text-heart" aria-hidden />}
        {error && <p role="alert" className="p-4 text-sm text-heart-deep dark:text-coral">{t("failed", { provider: t("providers.dropbox") })}</p>}
        {entries && !entries.length && <p className="p-4 text-sm text-ink/60 dark:text-white/60">{t("emptyFolder")}</p>}
        <ul className="grid">
          {entries?.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => (e.folder ? setPath((p) => [...p, e.id]) : onPick(e.id))}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-start hover:bg-blush dark:hover:bg-white/5">
                {e.folder ? <Folder className="size-5 text-[#0061FF]" aria-hidden /> : <FileIcon className="size-5 text-heart" aria-hidden />}
                <span className="truncate flex-1">{e.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}

/** "Importar do Drive/Dropbox": hands the picked file to `onFile` (a tool input, or "Meus arquivos"). */
export function CloudImport({ onFile, accept, locale }: { onFile: (f: File) => void | Promise<void>; accept?: string; locale: string }) {
  const t = useTranslations("cloud");
  const me = useMe();
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dropbox, setDropbox] = useState(false);
  if (!me?.user) return null;
  const providers = me.cloud.enabled.filter((p) => p === "dropbox" || me.cloud.drivePicker);
  if (!providers.length) return null;

  const fetchFile = async (p: Provider, id: string) => {
    setBusy(p); setError(null);
    try {
      const r = await fetch(`/api/cloud/${p}/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
      if (r.status === 409) return window.location.assign(connectUrl(p));
      if (!r.ok) return setError(r.status === 413 ? t("tooLarge") : t("failed", { provider: t(`providers.${p}`) }));
      const cd = r.headers.get("content-disposition") ?? "";
      const name = decodeURIComponent(cd.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? "arquivo");
      const blob = await r.blob();
      await onFile(new File([blob], name, { type: blob.type }));
    } catch {
      setError(t("failed", { provider: t(`providers.${p}`) }));
    } finally {
      setBusy(null);
    }
  };

  const start = async (p: Provider) => {
    setError(null);
    if (!me.cloud.connected.includes(p)) return window.location.assign(connectUrl(p));
    if (p === "dropbox") return setDropbox(true);
    try {
      const id = await pickFromDrive(accept, locale);
      if (id) await fetchFile("gdrive", id);
    } catch {
      setError(t("failed", { provider: t("providers.gdrive") }));
    }
  };

  return (
    <div className="grid gap-2 justify-items-center" data-testid="cloud-import">
      <div className="flex flex-wrap justify-center gap-2">
        {providers.map((p) => (
          <button key={p} type="button" className={small} disabled={busy !== null} onClick={() => start(p)}>
            {busy === p ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ProviderMark p={p} />}
            {busy === p ? t("importing") : t("importFrom", { provider: t(`providers.${p}`) })}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-heart-deep dark:text-coral">{error}</p>}
      {dropbox && <DropboxPicker onClose={() => setDropbox(false)} onPick={(id) => { setDropbox(false); fetchFile("dropbox", id); }} />}
    </div>
  );
}

/** Connected accounts with "Desconectar" (shown in "Meus arquivos"). */
export function CloudConnections({ onChange }: { onChange?: (msg: string) => void }) {
  const t = useTranslations("cloud");
  const me = useMe();
  const [linked, setLinked] = useState<Provider[] | null>(null);
  if (!me?.user || !me.cloud.enabled.length) return null;
  const list = linked ?? me.cloud.connected;

  const drop = async (p: Provider) => {
    const r = await fetch(`/api/cloud/${p}`, { method: "DELETE" });
    if (!r.ok) return onChange?.(t("failed", { provider: t(`providers.${p}`) }));
    setLinked(list.filter((x) => x !== p));
    loadMe(true);
    onChange?.(t("disconnected", { provider: t(`providers.${p}`) }));
  };

  return (
    <div className="mt-6 grid gap-2 text-sm" data-testid="cloud-connections">
      <p className="font-semibold">{t("title")}</p>
      {me.cloud.enabled.map((p) => (
        <div key={p} className="flex items-center gap-2">
          <ProviderMark p={p} />
          <span className="flex-1 truncate">{t(`providers.${p}`)}</span>
          {list.includes(p) ? (
            <button type="button" onClick={() => drop(p)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold hover:bg-heart/10 text-heart-deep dark:text-coral" aria-label={t("disconnect", { provider: t(`providers.${p}`) })}>
              <Link2Off className="size-3.5" aria-hidden />{t("disconnect", { provider: "" }).trim()}
            </button>
          ) : (
            <a href={connectUrl(p)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold hover:bg-ink/5 dark:hover:bg-white/10"><UploadCloud className="size-3.5" aria-hidden />{t("connect")}</a>
          )}
        </div>
      ))}
    </div>
  );
}

