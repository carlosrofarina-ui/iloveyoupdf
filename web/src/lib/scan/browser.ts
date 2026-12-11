"use client";
import { applyFilter, detectQuad, insetQuad, quadSize, scaleQuad, toGray, warp, type Filter, type Quad, type Rgba } from "./geometry";

export const MAX_SIDE = 2400;
export type Quality = "high" | "medium" | "low";
export const QUALITIES: Quality[] = ["high", "medium", "low"];
/** [scale of the rectified image, JPEG quality] */
export const QUALITY: Record<Quality, [number, number]> = { high: [1, 0.9], medium: [0.75, 0.8], low: [0.5, 0.7] };

const canvas = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });

/** Decodes an image file (respecting EXIF orientation) into a canvas capped at MAX_SIDE. */
export async function loadImage(src: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(src, { imageOrientation: "from-image" });
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = canvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

export function rotate90(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = canvas(src.height, src.width);
  const ctx = c.getContext("2d")!;
  ctx.translate(c.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, 0, 0);
  return c;
}

const pixels = (c: HTMLCanvasElement): Rgba => {
  const d = c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  return { data: d.data, width: d.width, height: d.height };
};

/** Finds the document on a ~400 px copy; falls back to a slightly inset full frame. */
export function autoQuad(src: HTMLCanvasElement): Quad {
  const k = Math.min(1, 400 / Math.max(src.width, src.height));
  const small = canvas(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k)));
  small.getContext("2d")!.drawImage(src, 0, 0, small.width, small.height);
  const q = detectQuad(toGray(pixels(small)));
  return q ? scaleQuad(q, 1 / k) : insetQuad(src.width, src.height);
}

/** Rectifies + filters a page into a canvas whose long side is at most `maxSide`. */
export function render(src: HTMLCanvasElement, quad: Quad, filter: Filter, maxSide: number): HTMLCanvasElement {
  const size = quadSize(quad);
  const k = Math.min(1, maxSide / Math.max(size.width, size.height));
  const w = Math.max(1, Math.round(size.width * k)), h = Math.max(1, Math.round(size.height * k));
  const out = applyFilter(warp(pixels(src), quad, w, h), filter);
  const c = canvas(w, h);
  c.getContext("2d")!.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return c;
}

export const toJpeg = (c: HTMLCanvasElement, q: number) =>
  new Promise<Uint8Array>((res, rej) =>
    c.toBlob((b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a))) : rej(new Error("encode"))), "image/jpeg", q));
