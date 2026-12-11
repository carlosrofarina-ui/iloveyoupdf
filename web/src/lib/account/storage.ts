import { mkdir, readFile, rm, writeFile, readdir, stat } from "fs/promises";
import path from "path";

/** Persistent volume (docker: user-data:/data). */
export const dataDir = () => process.env.DATA_DIR ?? "/data";
const safe = (s: string) => {
  if (!/^[\w-]+$/.test(s)) throw new Error("bad path segment");
  return s;
};
export const historyPath = (userId: string, fileId: string) => path.join(dataDir(), "history", safe(userId), safe(fileId));
export const signPath = (requestId: string, kind: "original" | "signed") => path.join(dataDir(), "sign", safe(requestId), `${kind}.pdf`);

export async function put(p: string, bytes: Uint8Array) {
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, bytes);
}
export const get = (p: string) => readFile(p);
export const remove = (p: string) => rm(p, { force: true });
export const removeDir = (p: string) => rm(p, { force: true, recursive: true });

/** Lists `<root>/<a>/<b>` entries as [a, b] pairs (missing root → empty). */
export async function listTwoLevels(root: string): Promise<[string, string][]> {
  const out: [string, string][] = [];
  let first: string[] = [];
  try { first = await readdir(root); } catch { return out; }
  for (const a of first) {
    const dir = path.join(root, a);
    if (!(await stat(dir)).isDirectory()) continue;
    for (const b of await readdir(dir)) out.push([a, b]);
  }
  return out;
}
