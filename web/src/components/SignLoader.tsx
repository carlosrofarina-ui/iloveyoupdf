"use client";
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

/** The signer (pdf.js, pdf-lib, handwriting fonts) is only downloaded on the sign page. */
export const SignLoader = dynamic(() => import("./Signer"), {
  ssr: false,
  loading: () => <div className="mt-10 grid place-items-center h-48"><Loader2 className="size-8 animate-spin text-heart" aria-hidden /></div>,
});
