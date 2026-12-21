"use client";
import { brandExport, loadLogo } from "@/lib/pdf-logo";
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Download, FileUp, ShieldCheck } from "lucide-react";
import { getTool } from "@/lib/tools";
import { loadPdfjs } from "@/lib/sign/browser";
import { parseDxf, type Drawing } from "@/lib/cad/dxf";
import { toDxf, toPdf, papers, type Options } from "@/lib/cad/pdf";

const control =
  "block mt-1 w-full rounded-xl border border-ink/25 dark:border-white/30 bg-white dark:bg-night p-3 focus:border-heart";
const action =
  "hero-wash inline-flex justify-center gap-2 rounded-full px-7 py-3 text-white font-bold disabled:opacity-50";
export default function CadTool({ toolId }: { toolId: string }) {
  const tool = getTool(toolId)!,
    pdf = tool.out === "dxf",
    t = useTranslations(),
    c = useTranslations("cad");
  const [file, setFile] = useState<File>(),
    [drawing, setDrawing] = useState<Drawing>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [result, setResult] = useState(""),
    [page, setPage] = useState(1);
  const [options, setOptions] = useState<Options>({
    paper: "A4",
    landscape: false,
    scale: 0,
    width: 0.25,
    layers: [],
  });
  const layers = Array.from(new Set(drawing?.shapes.map((s) => s.layer)));
  const name = file?.name.replace(/\.[^.]+$/, "") + "." + tool.out;
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result);
    },
    [result],
  );
  function fail(e: unknown) {
    const key = e instanceof Error ? e.message : "";
    setError(
      c(["scan", "binary", "version", "limit"].includes(key) ? key : "invalid"),
    );
  }
  async function open(f: File) {
    setResult("");
    setError("");
    setFile(undefined);
    setDrawing(undefined);
    setBusy(true);
    try {
      if (f.size > (pdf ? 100 : 16) * 1000000) throw Error("limit");
      if (!pdf) {
        const d = parseDxf(await f.text());
        setDrawing(d);
        setOptions({
          ...options,
          layers: Array.from(new Set(d.shapes.map((s) => s.layer))),
        });
      }
      setFile(f);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      if (pdf) {
        const lib = await loadPdfjs(),
          task = lib.getDocument({
            data: new Uint8Array(await file.arrayBuffer()),
          });
        try {
          const doc = await task.promise;
          const text = await toDxf(await doc.getPage(page), lib.OPS);
          setResult(
            URL.createObjectURL(new Blob([text], { type: "image/vnd.dxf" })),
          );
        } finally {
          await task.destroy();
        }
      } else if (drawing) {
        const bytes = await brandExport(await toPdf(drawing, options), await loadLogo());
        setResult(
          URL.createObjectURL(
            new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
          ),
        );
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="my-8 space-y-5 rounded-3xl border border-ink/10 bg-white p-5 text-ink shadow-sm dark:border-white/15 dark:bg-night-2 dark:text-white sm:p-7">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-heart/40 bg-blush p-6 text-center focus-within:ring-2 dark:bg-night">
        <FileUp className="text-heart" aria-hidden />
        <span className="max-w-full break-all font-semibold">
          {file?.name || t("tool.choose")}
        </span>
        <small dir="ltr">
          {pdf ? "PDF · 100 MB" : "DXF ASCII · R12–2018 · 16 MB"}
        </small>
        <input
          type="file"
          className="sr-only"
          data-testid="file-input"
          disabled={busy}
          accept={tool.accept}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void open(f);
            e.target.value = "";
          }}
        />
      </label>
      {drawing?.ignored.length ? (
        <p role="status" className="break-words">
          {c("ignored")} · {drawing.ignored.join(", ")}
        </p>
      ) : null}
      <fieldset
        disabled={busy}
        className="grid gap-4 sm:grid-cols-2"
        onChange={() => {
          setResult("");
          setError("");
        }}
      >
        {pdf ? (
          <label>
            {c("page")}
            <input
              type="number"
              min="1"
              className={control}
              value={page || ""}
              onChange={(e) => setPage(+e.target.value)}
            />
          </label>
        ) : (
          <>
            <label>
              {c("paper")}
              <select
                className={control}
                value={options.paper}
                onChange={(e) =>
                  setOptions({
                    ...options,
                    paper: e.target.value as Options["paper"],
                  })
                }
              >
                {Object.keys(papers).map((p) => (
                  <option key={p}>{p}</option>
                ))}
                <option value="fit">{c("fit")}</option>
              </select>
            </label>
            <label>
              {c("scale")}
              <select
                className={control}
                value={options.scale}
                onChange={(e) =>
                  setOptions({ ...options, scale: +e.target.value })
                }
              >
                <option value="0">{c("fit")}</option>
                {[1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].map((v) => (
                  <option key={v} value={v}>
                    1:{v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {c("width")} (mm)
              <select
                className={control}
                value={options.width}
                onChange={(e) =>
                  setOptions({ ...options, width: +e.target.value })
                }
              >
                {[0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1].map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            </label>
            {options.paper !== "fit" && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={options.landscape}
                  onChange={(e) =>
                    setOptions({ ...options, landscape: e.target.checked })
                  }
                />
                {c("landscape")}
              </label>
            )}
            {layers.length > 0 && (
              <fieldset className="max-h-52 overflow-auto sm:col-span-2">
                <legend className="mb-2 font-bold">
                  {c("layers")} · {options.layers.length}/{layers.length}
                </legend>
                {layers.map((l) => (
                  <label
                    key={l}
                    className="me-2 mb-2 inline-flex items-center gap-2 break-all rounded-xl bg-blush px-3 py-2 dark:bg-night"
                  >
                    <input
                      type="checkbox"
                      checked={options.layers.includes(l)}
                      onChange={(e) =>
                        setOptions({
                          ...options,
                          layers: e.target.checked
                            ? [...options.layers, l]
                            : options.layers.filter((a) => a !== l),
                        })
                      }
                    />
                    <bdi>{l}</bdi>
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="text-heart-deep dark:text-coral">
          {error}
        </p>
      )}
      {result ? (
        <a
          className={action}
          href={result}
          download={name}
          data-testid="download-main"
        >
          <Download aria-hidden />
          {t("tool.download", { file: name })}
        </a>
      ) : (
        <button
          className={action}
          disabled={
            !file ||
            busy ||
            (pdf
              ? !(page > 0 && Number.isInteger(page))
              : !options.layers.length)
          }
          data-testid="convert-run"
          onClick={run}
        >
          {busy ? "…" : t("tools." + toolId + ".name")}
        </button>
      )}
      <p className="flex items-center gap-2 text-sm">
        <ShieldCheck aria-hidden className="size-5" />
        {t("tool.local")}
      </p>
    </div>
  );
}
