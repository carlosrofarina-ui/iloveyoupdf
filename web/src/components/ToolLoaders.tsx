"use client";
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

const loading = () => <div className="mt-10 grid place-items-center h-48"><Loader2 className="size-8 animate-spin text-heart" aria-hidden /></div>;

/** pdf.js / pdf-lib are only downloaded on these tool pages. */
export const PageToolLoader = dynamic(() => import("./PageTool"), { ssr: false, loading });
export const MarkdownLoader = dynamic(() => import("./MarkdownTool"), { ssr: false, loading });
export const EditLoader = dynamic(() => import("./PdfEditor"), { ssr: false, loading });
export const FormsLoader = dynamic(() => import("./PdfForms"), { ssr: false, loading });
export const FlowLoader = dynamic(() => import("./FlowRunner"), { ssr: false, loading });
export const CompareLoader = dynamic(() => import("./CompareTool"), { ssr: false, loading });
