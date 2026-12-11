import { PDFDocument } from "pdf-lib";
import { keptPages } from "./select";
import { zip } from "@/lib/scan/zip";

async function copy(src: PDFDocument, indices: number[]) {
  const doc = await PDFDocument.create();
  for (const p of await doc.copyPages(src, indices)) doc.addPage(p);
  return doc.save();
}

/** PDF without the selected pages. */
export async function removePages(bytes: Uint8Array, selected: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const keep = keptPages(src.getPageCount(), selected);
  if (!keep.length) throw new Error("empty");
  return copy(src, keep);
}

/** One PDF with the selected pages, or a ZIP with one PDF per page. */
export async function extractPages(bytes: Uint8Array, selected: number[], mode: "single" | "each", base: string) {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  if (!selected.length) throw new Error("empty");
  if (mode === "single") return { name: `${base}-extract.pdf`, type: "application/pdf", data: await copy(src, selected) };
  const files = [];
  for (const i of selected) files.push({ name: `${base}-p${i + 1}.pdf`, data: await copy(src, [i]) });
  return { name: `${base}-pages.zip`, type: "application/zip", data: zip(files) };
}
