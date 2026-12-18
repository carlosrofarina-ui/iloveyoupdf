/** Real-type checks for the document conversions: inputs before they reach Stirling, outputs before the user gets them. */
import { inflateRawSync } from "node:zlib";

export const isPdf = (b: Uint8Array) => b.length > 8 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;
export const isZip = (b: Uint8Array) => b.length >= 22 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;

/** A complete PDF: header and an %%EOF in the last kilobytes. */
export function pdfOk(b: Uint8Array): boolean {
  if (!isPdf(b)) return false;
  return Buffer.from(b.subarray(Math.max(0, b.length - 2048))).toString("latin1").includes("%%EOF");
}

/** Text upload (CSV, Markdown, EML): no NUL bytes in the first 64 KiB unless it is UTF-16 with a BOM. */
export function isText(b: Uint8Array): boolean {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true;
  return !b.subarray(0, 65536).includes(0);
}

export interface ZipEntry { name: string; data: () => Buffer }

/** Reads a zip's central directory (stored or deflated entries). Null if it is not a complete zip. */
export function readZip(buf: Uint8Array): ZipEntry[] | null {
  if (!isZip(buf)) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) return null;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = Buffer.from(buf.subarray(p + 46, p + 46 + nameLen)).toString("utf8");
    out.push({
      name,
      data: () => {
        if (local + 30 > buf.length || dv.getUint32(local, true) !== 0x04034b50) throw new Error("bad zip entry");
        const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const raw = Buffer.from(buf.subarray(start, start + csize));
        if (method === 0) return raw;
        if (method === 8) return inflateRawSync(raw, { maxOutputLength: 512 * 1024 * 1024 });
        throw new Error("unsupported zip method");
      },
    });
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

/** EPUB: a zip whose "mimetype" entry says application/epub+zip and that has an OPF package. */
export function epubOk(b: Uint8Array): boolean {
  const z = readZip(b);
  if (!z) return false;
  try {
    const mt = z.find((e) => e.name === "mimetype");
    return !!mt && mt.data().toString("ascii").trim() === "application/epub+zip" && z.some((e) => /\.opf$/i.test(e.name));
  } catch {
    return false;
  }
}
