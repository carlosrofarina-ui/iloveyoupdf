/** CSV reading for CSV → PDF: encoding and separator detection plus an RFC 4180 parser. Pure, browser and Node. */

export type Encoding = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
export const SEPARATORS = [",", ";", "\t", "|"] as const;
export type Separator = (typeof SEPARATORS)[number];

/** Decodes the bytes: BOM first, then strict UTF-8, else Windows-1252 (Excel's "CSV" on Windows). */
export function decodeCsv(bytes: Uint8Array): { text: string; encoding: Encoding } {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "utf-8" };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "utf-16le" };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), encoding: "utf-16be" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" };
  }
}

/** Parses CSV text with quoted fields ("" escapes, separators and line breaks inside quotes). Drops blank lines. */
export function parseCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, i = 0;
  const push = () => { row.push(field); field = ""; };
  const end = () => { push(); if (row.length > 1 || row[0] !== "") rows.push(row); row = []; };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false;
      } else field += c;
      i++;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === sep) push();
    else if (c === "\r") { if (text[i + 1] === "\n") i++; end(); }
    else if (c === "\n") end();
    else field += c;
    i++;
  }
  if (field !== "" || row.length) end();
  return rows;
}

/** Picks the separator that splits the first lines into the most consistent number of columns (> 1). */
export function detectSeparator(text: string): Separator {
  const sample = text.slice(0, 64 * 1024);
  let best: Separator = ",", bestScore = -1;
  for (const sep of SEPARATORS) {
    const rows = parseCsv(sample, sep).slice(0, 30);
    if (rows.length > 1 && sample.length >= 64 * 1024) rows.pop(); // last line may be cut
    const counts = rows.map((r) => r.length);
    if (!counts.length) continue;
    const freq = new Map<number, number>();
    for (const n of counts) freq.set(n, (freq.get(n) ?? 0) + 1);
    const [mode, hits] = [...freq].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    if (mode < 2) continue;
    const score = hits / counts.length * 1000 + mode;
    if (score > bestScore) { best = sep; bestScore = score; }
  }
  return best;
}

export interface CsvTable { encoding: Encoding; separator: Separator; header: string[]; rows: string[][]; columns: number }

/** Bytes → table: first row is the header; short rows are padded so every row has the same width. */
export function readCsv(bytes: Uint8Array): CsvTable {
  const { text, encoding } = decodeCsv(bytes);
  const separator = detectSeparator(text);
  const all = parseCsv(text, separator);
  const columns = Math.max(1, ...all.map((r) => r.length));
  const pad = (r: string[]) => (r.length < columns ? [...r, ...Array(columns - r.length).fill("")] : r);
  const [header = [], ...rows] = all;
  return { encoding, separator, header: pad(header), rows: rows.map(pad), columns };
}
