/**
 * "Sanitizar PDF": inventory of risky/private content (before and after) and the removal of hidden
 * annotations, all with pdf-lib in the browser. JavaScript, embedded files, links and metadata are removed by
 * Stirling (/api/v1/security/sanitize-pdf); the report compares what was found with what is left.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFStream, PDFString, PDFHexString, PDFRef, type PDFObject } from "pdf-lib";

export type Category = "javascript" | "embeddedFiles" | "links" | "metadata" | "xmp" | "hidden";
export const CATEGORIES: Category[] = ["javascript", "embeddedFiles", "links", "metadata", "xmp", "hidden"];
/** Option → Stirling form field ("hidden" is handled here, before the upload). */
export const STIRLING_FIELD: Partial<Record<Category, string>> = {
  javascript: "removeJavaScript", embeddedFiles: "removeEmbeddedFiles", links: "removeLinks", metadata: "removeMetadata", xmp: "removeXMPMetadata",
};

export interface Report {
  pages: number;
  counts: Record<Category, number>;
  /** Short human-readable samples (link targets, attachment names, metadata keys), max 5 per category. */
  samples: Record<Category, string[]>;
  /** Hidden optional-content layers (counted in "hidden"; their content stays in the page). */
  hiddenLayers: number;
}

const INFO_KEYS = ["Title", "Author", "Subject", "Keywords", "Creator", "Producer", "CreationDate", "ModDate", "Trapped"];
const HIDDEN = 2, NOVIEW = 32;

const str = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : "");
const dictOf = (o: PDFObject | undefined): PDFDict | undefined => (o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : undefined);

export async function analyzePdf(bytes: Uint8Array): Promise<Report> {
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  const samples = Object.fromEntries(CATEGORIES.map((c) => [c, [] as string[]])) as Record<Category, string[]>;
  const add = (c: Category, s?: string) => { counts[c]++; if (s && samples[c].length < 5 && !samples[c].includes(s)) samples[c].push(s.length > 80 ? s.slice(0, 79) + "…" : s); };
  const ctx = pdf.context;
  const look = (d: PDFDict) => d.lookup.bind(d);
  const visit = (d: PDFDict) => {
    const get = look(d);
    const s = get(PDFName.of("S"));
    const sub = get(PDFName.of("Subtype"));
    // actions: JavaScript and Launch (runs a program) count as active content
    if (d.has(PDFName.of("JS")) || (s instanceof PDFName && (s.decodeText() === "JavaScript" || s.decodeText() === "Launch"))) add("javascript", s instanceof PDFName ? s.decodeText() : "JavaScript");
    if (s instanceof PDFName && ["URI", "GoToR", "SubmitForm", "ImportData"].includes(s.decodeText())) add("links", str(get(PDFName.of("URI"))) || str(dictOf(get(PDFName.of("F")))?.get(PDFName.of("F"))) || s.decodeText());
    // a file specification carrying the file itself (/EF): attachments and file-attachment annotations
    if (d.has(PDFName.of("EF"))) add("embeddedFiles", str(get(PDFName.of("UF"))) || str(get(PDFName.of("F"))) || undefined);
    if (sub instanceof PDFName && d.has(PDFName.of("Rect"))) {
      const f = get(PDFName.of("F"));
      if (f instanceof PDFNumber && (f.asNumber() & (HIDDEN | NOVIEW))) add("hidden", sub instanceof PDFName ? sub.decodeText() : "Annot");
    }
    // direct (inline) dictionaries: actions inside annotations, file specs inside name trees…
    for (const [, v] of d.entries()) walk(v);
  };
  // only what the document can reach from its trailer: orphaned objects are not part of the document
  const seen = new Set<string>();
  const walk = (o: PDFObject | undefined) => {
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) return;
      seen.add(o.tag);
      walk(ctx.lookup(o));
    } else if (o instanceof PDFStream) visit(o.dict);
    else if (o instanceof PDFDict) visit(o);
    else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) walk(o.get(i));
  };
  walk(ctx.trailerInfo.Root);
  const info = ctx.lookup(ctx.trailerInfo.Info);
  if (info instanceof PDFDict) for (const k of INFO_KEYS) { const v = str(info.lookup(PDFName.of(k))); if (v) add("metadata", k); }
  const meta = pdf.catalog.lookup(PDFName.of("Metadata"));
  if (meta instanceof PDFStream || meta instanceof PDFRawStream) add("xmp", "XMP");
  // hidden optional-content layers (/OCProperties /D /OFF)
  const ocp = pdf.catalog.lookup(PDFName.of("OCProperties"));
  const off = ocp instanceof PDFDict ? dictOf(ocp.lookup(PDFName.of("D")))?.lookup(PDFName.of("OFF")) : undefined;
  const hiddenLayers = off instanceof PDFArray ? off.size() : 0;
  for (let i = 0; i < hiddenLayers; i++) add("hidden", str(dictOf((off as PDFArray).lookup(i))?.lookup(PDFName.of("Name"))) || "layer");
  return { pages: pdf.getPageCount(), counts, samples, hiddenLayers };
}

/** Removes hidden / no-view annotations from every page. Returns the new bytes and how many were removed. */
export async function removeHiddenAnnots(bytes: Uint8Array): Promise<{ bytes: Uint8Array; removed: number }> {
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  let removed = 0;
  for (const page of pdf.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const a = annots.lookup(i);
      const f = a instanceof PDFDict ? a.lookup(PDFName.of("F")) : undefined;
      if (f instanceof PDFNumber && f.asNumber() & (HIDDEN | NOVIEW)) {
        const ref = annots.get(i);
        annots.remove(i);
        if (ref instanceof PDFRef) pdf.context.delete(ref);
        removed++;
      }
    }
  }
  if (!removed) return { bytes, removed };
  return { bytes: await pdf.save({ useObjectStreams: false }), removed };
}

/** References reachable from the trailer (Root, Info, Encrypt). */
function reachable(pdf: PDFDocument): Set<string> {
  const ctx = pdf.context;
  const seen = new Set<string>();
  const walk = (o: PDFObject | undefined) => {
    if (o instanceof PDFRef) { if (!seen.has(o.tag)) { seen.add(o.tag); walk(ctx.lookup(o)); } }
    else if (o instanceof PDFStream) walk(o.dict);
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) walk(v);
    else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) walk(o.get(i));
  };
  for (const k of ["Root", "Info", "Encrypt"] as const) walk(ctx.trailerInfo[k] as PDFObject | undefined);
  return seen;
}

/**
 * Final pass after Stirling: attachments it leaves behind (catalog/page /AF "associated files", file-attachment
 * annotations) are removed when that option is on, then the file is rewritten without unreachable objects, since
 * unlinked scripts and attachments (and the attached file's bytes) can stay in the file as orphans.
 */
export async function finishSanitize(bytes: Uint8Array, o: { embeddedFiles: boolean }): Promise<{ bytes: Uint8Array; dropped: number }> {
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (o.embeddedFiles) {
    pdf.catalog.delete(PDFName.of("AF"));
    const names = pdf.catalog.lookup(PDFName.of("Names"));
    if (names instanceof PDFDict) names.delete(PDFName.of("EmbeddedFiles"));
    for (const page of pdf.getPages()) {
      page.node.delete(PDFName.of("AF"));
      const annots = page.node.Annots();
      for (let i = (annots?.size() ?? 0) - 1; i >= 0; i--) {
        const a = annots!.lookup(i);
        const sub = a instanceof PDFDict ? a.lookup(PDFName.of("Subtype")) : undefined;
        if (sub instanceof PDFName && sub.decodeText() === "FileAttachment") annots!.remove(i);
      }
    }
  }
  // Stirling leaves empty /AA (additional actions) dictionaries as references; some readers warn about them
  for (const node of [pdf.catalog, ...pdf.getPages().map((p) => p.node)]) {
    const aa = node.lookup(PDFName.of("AA"));
    if (aa instanceof PDFDict && aa.entries().length === 0) node.delete(PDFName.of("AA"));
  }
  const keep = reachable(pdf);
  let dropped = 0;
  for (const [ref] of pdf.context.enumerateIndirectObjects()) if (!keep.has(ref.tag)) { pdf.context.delete(ref); dropped++; }
  return { bytes: await pdf.save({ useObjectStreams: false, updateFieldAppearances: false }), dropped };
}

/** True when the bytes are a PDF pdf-lib can open with at least one page. */
export async function opensOk(bytes: Uint8Array): Promise<boolean> {
  try {
    if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return false;
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return pdf.getPageCount() > 0;
  } catch { return false; }
}
