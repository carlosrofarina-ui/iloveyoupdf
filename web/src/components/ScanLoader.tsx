"use client";
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

/** The scanner (and pdf-lib) is only downloaded on the scan page. */
export const ScanLoader = dynamic<{ relay?: string }>(() => import("./Scanner"), {
  ssr: false,
  loading: () => <div className="mt-10 grid place-items-center h-48"><Loader2 className="size-8 animate-spin text-heart" aria-hidden /></div>,
});
