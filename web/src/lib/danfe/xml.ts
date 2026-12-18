/**
 * Minimal, dependency-free XML reader for NF-e documents (works in the browser and in Node tests).
 * Elements, attributes, text, CDATA and the predefined/numeric entities. Namespace prefixes are dropped.
 * DOCTYPE is refused (no entity expansion), so a hostile file cannot blow up memory.
 */
export interface XNode { name: string; attrs: Record<string, string>; children: XNode[]; text: string }

export class XmlError extends Error {}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ENT[e] ?? m;
  });
const local = (n: string) => n.slice(n.indexOf(":") + 1);

export function parseXml(src: string): XNode {
  const s = src.replace(/^﻿/, "");
  if (/<!DOCTYPE/i.test(s)) throw new XmlError("doctype");
  const root: XNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: XNode[] = [root];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf("<", i);
    const top = stack[stack.length - 1];
    if (lt < 0) { if (s.slice(i).trim()) throw new XmlError("text"); break; }
    if (lt > i) top.text += decodeEntities(s.slice(i, lt));
    if (s.startsWith("<!--", lt)) { const e = s.indexOf("-->", lt); if (e < 0) throw new XmlError("comment"); i = e + 3; continue; }
    if (s.startsWith("<![CDATA[", lt)) { const e = s.indexOf("]]>", lt); if (e < 0) throw new XmlError("cdata"); top.text += s.slice(lt + 9, e); i = e + 3; continue; }
    if (s.startsWith("<?", lt)) { const e = s.indexOf("?>", lt); if (e < 0) throw new XmlError("pi"); i = e + 2; continue; }
    const gt = s.indexOf(">", lt);
    if (gt < 0) throw new XmlError("tag");
    const body = s.slice(lt + 1, gt);
    i = gt + 1;
    if (body[0] === "/") {
      const name = local(body.slice(1).trim());
      const open = stack.pop();
      if (!open || open === root || open.name !== name) throw new XmlError("mismatch");
      continue;
    }
    const selfClose = body.endsWith("/");
    const m = /^([\w.:-]+)/.exec(body);
    if (!m) throw new XmlError("tag");
    const node: XNode = { name: local(m[1]), attrs: {}, children: [], text: "" };
    const re = /([\w.:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let a: RegExpExecArray | null;
    while ((a = re.exec(body.slice(m[1].length)))) node.attrs[local(a[1])] = decodeEntities(a[3] ?? a[4] ?? "");
    top.children.push(node);
    if (!selfClose) stack.push(node);
  }
  if (stack.length !== 1) throw new XmlError("unclosed");
  const el = root.children;
  if (el.length !== 1) throw new XmlError("root");
  return el[0];
}

/** First descendant (depth-first) or child path: path("ide/nNF"). */
export function child(n: XNode | undefined, path: string): XNode | undefined {
  let cur = n;
  for (const p of path.split("/")) { cur = cur?.children.find((c) => c.name === p); if (!cur) return undefined; }
  return cur;
}
export const all = (n: XNode | undefined, name: string) => (n ? n.children.filter((c) => c.name === name) : []);
export function find(n: XNode, name: string): XNode | undefined {
  for (const c of n.children) { if (c.name === name) return c; const f = find(c, name); if (f) return f; }
  return undefined;
}
export const txt = (n: XNode | undefined, path: string) => child(n, path)?.text.trim() ?? "";
