import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { brandExport } from "./pdf-logo";

/** The shared proxy only calls this for conversions from non-PDF inputs. */
export async function brandConversion(bytes: Uint8Array) {
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") return bytes;
  try {
    return await brandExport(bytes, await readFile(join(process.cwd(), "public", "pdf-logo.png")));
  } catch {
    // Preserve a converter result that pdf-lib cannot safely rewrite (e.g. encrypted).
    return bytes;
  }
}
