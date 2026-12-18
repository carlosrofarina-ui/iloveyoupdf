import * as UTIF from "utif2";

export interface Raster { width: number; height: number; rgba: Uint8Array }

/** Every page of a TIFF (LZW, Deflate, PackBits, JPEG, CCITT G3/G4…) as RGBA, with UTIF.js (MIT). */
export function decodeTiff(bytes: Uint8Array): Raster[] {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const ifds = UTIF.decode(buf).filter((ifd) => ifd.t256 && ifd.t257);
  if (!ifds.length) throw new Error("not a TIFF");
  return ifds.map((ifd) => {
    UTIF.decodeImage(buf, ifd);
    if (!ifd.width || !ifd.height) throw new Error("unsupported TIFF page");
    return { width: ifd.width, height: ifd.height, rgba: new Uint8Array(UTIF.toRGBA8(ifd)) };
  });
}
