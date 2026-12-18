import type { Raster } from "./tiff";

/* libheif-js (LGPL-3.0, docs/licencas.md): the unmodified WASM bundle is served as its own file
 * (/vendor/libheif/, copied by scripts/copy-vendor.mjs) and only downloaded when a HEIC is opened,
 * so it stays a separate, replaceable library. */
interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(img: { data: Uint8ClampedArray; width: number; height: number }, cb: (d: { data: Uint8ClampedArray } | null) => void): void;
  free?(): void;
}
interface LibHeif { HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[] } }
type Factory = (opts: { onRuntimeInitialized: (this: LibHeif) => void }) => unknown;

export const LIBHEIF_URL = "/vendor/libheif/libheif-bundle.mjs";

const defaultLoad = async (): Promise<Factory> => {
  const spec = typeof window === "undefined" ? "libheif-js/libheif-wasm/libheif-bundle.mjs" : LIBHEIF_URL;
  return ((await import(/* webpackIgnore: true */ /* @vite-ignore */ spec)) as { default: Factory }).default;
};

let lib: Promise<LibHeif> | null = null;
const getLib = (load: () => Promise<Factory>) =>
  (lib ??= load().then((factory) => new Promise<LibHeif>((resolve) => {
    factory({ onRuntimeInitialized() { resolve(this); } });
  })).catch((e) => { lib = null; throw e; }));

/** Every image of a HEIC/HEIF file (iPhone photos, bursts) as RGBA, decoded in the browser. */
export async function decodeHeic(bytes: Uint8Array, load: () => Promise<Factory> = defaultLoad): Promise<Raster[]> {
  const heif = await getLib(load);
  const images = new heif.HeifDecoder().decode(bytes);
  if (!images?.length) throw new Error("not a HEIF file");
  const out: Raster[] = [];
  for (const img of images) {
    const width = img.get_width(), height = img.get_height();
    const data = await new Promise<Uint8ClampedArray>((resolve, reject) =>
      img.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (d) => (d ? resolve(d.data) : reject(new Error("HEIF decode failed")))));
    out.push({ width, height, rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) });
    img.free?.();
  }
  return out;
}
