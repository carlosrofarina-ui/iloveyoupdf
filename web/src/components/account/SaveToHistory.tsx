"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2, Save } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { fmtBytes, secondary, useMe } from "./useMe";
import { linkOperationFile } from "@/lib/operations-client";

/** "Salvar no meu histórico" under a tool result. Only shown when signed in: without login nothing is stored. */
export function SaveToHistory({ url, name, tool, operationId }: { url: string; name: string; tool: string; operationId?: string | null }) {
  const t = useTranslations("history");
  const me = useMe();
  const [state, setState] = useState<"idle" | "busy" | "done" | string>("idle");
  if (!me?.user) return null;

  const save = async () => {
    setState("busy");
    try {
      const blob = await (await fetch(url)).blob();
      const form = new FormData();
      form.append("file", new File([blob], name, { type: blob.type }));
      form.append("tool", tool);
      const r = await fetch("/api/history", { method: "POST", body: form });
      if (r.ok) {
        // ties the entry in the operation history to the saved file
        const body = (await r.json().catch(() => ({}))) as { file?: { id: string } };
        if (operationId && body.file?.id) await linkOperationFile(operationId, body.file.id);
        return setState("done");
      }
      if (r.status === 413) {
        const body = (await r.json().catch(() => ({}))) as { error?: string; quota?: number };
        if (body.error === "quota_exceeded") return setState(t("quota_exceeded", { quota: fmtBytes(body.quota ?? 0) }));
      }
      setState(t("failed"));
    } catch {
      setState(t("failed"));
    }
  };

  if (state === "done")
    return (
      <p role="status" className="inline-flex flex-wrap items-center gap-2 text-sm font-semibold" data-testid="history-saved">
        <Check className="size-4 text-emerald-600" aria-hidden />{t("saved")}
        <Link href="/files" className="underline underline-offset-4">{t("open")}</Link>
      </p>
    );
  return (
    <div className="grid gap-2 justify-items-start">
      <button type="button" className={`${secondary} !py-2 text-sm`} disabled={state === "busy"} onClick={save}>
        {state === "busy" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}
        {state === "busy" ? t("saving") : t("save")}
      </button>
      {state !== "idle" && state !== "busy" && <p role="alert" className="text-sm text-heart-deep dark:text-coral">{state}</p>}
    </div>
  );
}
