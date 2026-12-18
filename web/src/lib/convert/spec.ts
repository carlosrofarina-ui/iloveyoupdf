export type InKind = "heic" | "webp" | "tiff" | "pdf";
export type OutKind = "pdf" | "jpg" | "png" | "svg";

/**
 * The image conversions that run in the browser (runner "convert" in tools.ts).
 * combine: every input becomes pages of ONE PDF; otherwise one output per image/page.
 */
export const CONVERT: Record<string, { from: InKind; to: OutKind; combine?: boolean; pages?: boolean }> = {
  "heic-to-pdf": { from: "heic", to: "pdf", combine: true },
  "heic-to-jpg": { from: "heic", to: "jpg" },
  "webp-to-pdf": { from: "webp", to: "pdf", combine: true },
  "webp-to-png": { from: "webp", to: "png" },
  "tiff-to-pdf": { from: "tiff", to: "pdf", combine: true },
  "pdf-to-png": { from: "pdf", to: "png", pages: true },
  "pdf-to-svg": { from: "pdf", to: "svg", pages: true },
};

export const MIME: Record<OutKind, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", svg: "image/svg+xml" };

/** "Foto.HEIC" → "Foto.jpg"; with a page number: "doc-3.png". */
export function outName(name: string, ext: string, page?: number): string {
  const base = name.replace(/\.[^.]+$/, "") || "file";
  return `${base}${page ? `-${page}` : ""}.${ext}`;
}

export function kindOf(name: string, type: string): InKind | null {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  if (["heic", "heif"].includes(ext) || /^image\/hei[cf]/.test(type)) return "heic";
  if (["tif", "tiff"].includes(ext) || type === "image/tiff") return "tiff";
  if (ext === "webp" || type === "image/webp") return "webp";
  if (ext === "pdf" || type === "application/pdf") return "pdf";
  return null;
}
