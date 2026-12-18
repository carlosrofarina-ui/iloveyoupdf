"use client";
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

// Placeholders sized like each tool's empty state, so the SEO block below does not jump when it mounts (CLS)
const box = (h: string) => function Loading() {
  return <div className={`mt-10 grid place-items-center ${h}`}><Loader2 className="size-8 animate-spin text-heart" aria-hidden /></div>;
};
const loading = box("h-48");

/** pdf.js / pdf-lib are only downloaded on these tool pages. */
export const PageToolLoader = dynamic(() => import("./PageTool"), { ssr: false, loading: box("h-[22rem] mb-16") });
export const MarkdownLoader = dynamic(() => import("./MarkdownTool"), { ssr: false, loading });
export const EditLoader = dynamic(() => import("./PdfEditor"), { ssr: false, loading: box("h-72") });
export const DanfeLoader = dynamic(() => import("./DanfeTool"), { ssr: false, loading });
export const SanitizeLoader = dynamic(() => import("./SanitizeTool"), { ssr: false, loading: box("h-72") });
export const InvoiceLoader = dynamic(() => import("./InvoiceTool"), { ssr: false, loading });
export const CadLoader = dynamic(() => import("./CadTool"), { ssr: false, loading });
export const ConvertLoader = dynamic(() => import("./ConvertTool"), { ssr: false, loading });
export const FormsLoader = dynamic(() => import("./PdfForms"), { ssr: false, loading: box("h-72") });
export const FlowLoader = dynamic(() => import("./FlowRunner"), { ssr: false, loading });
export const CompareLoader = dynamic(() => import("./CompareTool"), { ssr: false, loading: box("h-72") });
export const MdPdfLoader = dynamic(() => import("./MdPdfTool"), { ssr: false, loading: box("h-[34rem]") });
export const CsvLoader = dynamic(() => import("./CsvTool"), { ssr: false, loading });
export const CleanLoader = dynamic(() => import("./CleanTool"), { ssr: false, loading: box("h-72") });
