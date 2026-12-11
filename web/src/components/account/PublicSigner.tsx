"use client";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { loadPdfjs, trimCanvas } from "@/lib/sign/browser";
import { SignaturePad } from "@/components/SignaturePad";
import { FieldPage, type Field } from "./FieldPage";
import { input, primary } from "./useMe";

type Info = { fileName: string; status: "pending" | "signed" | "expired"; fields: Field[] };

/** Trim the drawn signature to its ink so it fills the field. */
async function trimmed(blob: Blob): Promise<Blob> {
  const img = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  c.getContext("2d")!.drawImage(img, 0, 0);
  const out = trimCanvas(c) ?? c;
  return new Promise((res) => out.toBlob((b) => res(b ?? blob), "image/png"));
}

export function PublicSigner({ token }: { token: string }) {
  const t = useTranslations("signer");
  const [info, setInfo] = useState<Info | "missing" | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(0);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const signature = useRef<(() => Promise<Blob | null>) | null>(null);

  useEffect(() => {
    (async () => {
      const r = await fetch(`/api/sign/${token}`, { cache: "no-store" });
      if (!r.ok) return setInfo("missing");
      const i: Info = await r.json();
      setInfo(i);
      if (i.status !== "pending") return;
      const bytes = new Uint8Array(await (await fetch(`/api/sign/${token}/file`)).arrayBuffer());
      const m = await loadPdfjs();
      const d = await m.getDocument({ data: bytes }).promise;
      setDoc(d);
      setPage(i.fields[0]?.page ?? 0);
    })().catch(() => setInfo("missing"));
  }, [token]);

  const submit = async () => {
    setError(null);
    if (name.trim().length < 2) return setError(t("needName"));
    const png = await signature.current?.();
    if (!png) return setError(t("needSignature"));
    setBusy(true);
    const form = new FormData();
    form.append("name", name);
    form.append("signature", await trimmed(png), "signature.png");
    const r = await fetch(`/api/sign/${token}`, { method: "POST", body: form });
    setBusy(false);
    if (r.ok) return setDone(true);
    const code = ((await r.json().catch(() => ({}))) as { error?: string }).error;
    setError(code === "expired" ? t("expired") : code === "already_signed" ? t("signed") : code === "bad_name" ? t("needName") : t("needSignature"));
  };

  if (info === null) return <div className="mt-16 grid place-items-center"><Loader2 className="size-8 animate-spin text-heart" aria-hidden /></div>;
  const note = (msg: string) => <p role="status" className="mt-10 glass rounded-2xl p-6 text-lg font-medium" data-testid="signer-status">{msg}</p>;
  if (info === "missing") return note(t("notFound"));
  if (done) return note(t("done"));
  if (info.status !== "pending") return note(info.status === "expired" ? t("expired") : t("signed"));

  return (
    <div>
      <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight break-words">{t("title", { file: info.fileName })}</h1>
      <p className="mt-2 text-lg text-ink/80 dark:text-white/75 max-w-2xl">{t("lead")}</p>
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_24rem] items-start">
        <div>
          <p className="mb-3 text-sm font-semibold">{t("fields", { n: info.fields.length })}</p>
          {doc ? <FieldPage doc={doc} page={page} setPage={setPage} fields={info.fields} /> : <Loader2 className="size-8 animate-spin text-heart" aria-hidden />}
        </div>
        <div className="glass rounded-[28px] p-6 grid gap-5 lg:sticky lg:top-24">
          <label className="font-medium">{t("fullName")}
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} className={input} />
          </label>
          <SignaturePad register={(fn) => (signature.current = fn)} />
          <p className="text-xs text-ink/65 dark:text-white/60">{t("legal")}</p>
          {error && <p role="alert" className="text-sm font-medium text-heart-deep dark:text-coral">{error}</p>}
          <button type="button" onClick={submit} disabled={busy} className={primary}>
            {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}{busy ? t("signing") : t("sign")}
          </button>
        </div>
      </div>
    </div>
  );
}
