/**
 * Code 128 encoder (sets B and C) → module widths, alternating bar/space, starting with a bar.
 * The DANFE prints the chave de acesso in Code 128C (pairs of digits); keys with letters
 * (alphanumeric CNPJ) fall back to set B.
 */
const P = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 "
  + "221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 "
  + "231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 "
  + "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 "
  + "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 "
  + "114131 311141 411131 211412 211214 211232 2331112").split(" ");
const START_B = 104, START_C = 105, STOP = 106;

/** Symbol values including start, check and stop. */
export function code128Values(data: string): number[] {
  if (!data || /[^\x20-\x7e]/.test(data)) throw new Error("code128: unsupported characters");
  const c = /^(\d\d)+$/.test(data);
  const vals = [c ? START_C : START_B];
  if (c) for (let i = 0; i < data.length; i += 2) vals.push(Number(data.slice(i, i + 2)));
  else for (const ch of data) vals.push(ch.charCodeAt(0) - 32);
  const check = vals.reduce((s, v, i) => s + v * (i || 1), 0) % 103;
  return [...vals, check, STOP];
}

/** Module widths (bar, space, bar, …); quiet zones not included. */
export function code128Widths(data: string): number[] {
  return code128Values(data).flatMap((v) => [...P[v]].map(Number));
}
