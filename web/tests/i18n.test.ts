import { describe, it, expect } from "vitest";
import { IntlMessageFormat } from "intl-messageformat";
import { existsSync, readFileSync } from "fs";
import { OVERLAYS } from "@/i18n/request";
import { TOOLS, GROUPS, choiceKey } from "@/lib/tools";
import { routing } from "@/i18n/routing";
import { LOCALES, isRtl } from "@/i18n/locales";

type Tree = { [k: string]: string | string[] | Tree };
const keys = (o: Tree, p = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === "object" && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
const get = (o: Tree, path: string) => path.split(".").reduce<unknown>((a, k) => (a as Tree)?.[k], o);
const read = (f: string) => JSON.parse(readFileSync(f, "utf8")) as Tree;
const deep = (a: Tree, b: Tree): Tree =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => {
    const x = a[k], y = b[k];
    return [k, x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x) ? deep(x as Tree, y as Tree) : y ?? x];
  }));
// overlay folders are merged over messages/<l>.json at runtime (src/i18n/request.ts)
const withOverlays = (l: string) => OVERLAYS.filter((d) => existsSync(`messages/${d}/${l}.json`)).reduce((m, d) => deep(m, read(`messages/${d}/${l}.json`)), read(`messages/${l}.json`));
const all = Object.fromEntries(routing.locales.map((l) => [l, withOverlays(l)])) as Record<string, Tree>;
const pt = all["pt-BR"];

describe("i18n", () => {
  it("routes 30 locales with pt-BR as default", () => {
    expect(routing.locales.slice(0, 3)).toEqual(["pt-BR", "es", "en"]);
    expect(routing.locales).toHaveLength(30);
    for (const l of ["fr", "de", "it", "nl", "pl", "tr", "ru", "uk", "ar", "hi", "ja", "ko", "zh-CN", "zh-TW", "id", "vi", "th", "ms", "sv", "da", "no", "fi", "cs", "ro", "hu", "el", "he"])
      expect(routing.locales, l).toContain(l);
    expect(routing.defaultLocale).toBe("pt-BR");
  });

  it("marks only Arabic and Hebrew as right-to-left", () => {
    expect(Object.keys(LOCALES).filter(isRtl)).toEqual(["ar", "he"]);
  });

  it.each(routing.locales.filter((l) => l !== "pt-BR"))("%s has exactly the same keys as pt-BR", (l) => {
    expect(keys(all[l]).sort()).toEqual(keys(pt as Tree).sort());
  });

  it.each(Object.keys(all))("%s covers every tool, group, field, choice and error code", (l) => {
    const m = all[l];
    for (const g of GROUPS) expect(get(m, `groups.${g}`), g).toBeTypeOf("string");
    for (const t of TOOLS) {
      expect(get(m, `tools.${t.id}.name`), t.id).toBeTypeOf("string");
      for (const f of t.fields) {
        expect(get(m, `fields.${f.name}.label`), f.name).toBeTypeOf("string");
        if (f.kind === "select") for (const c of f.choices) expect(get(m, `fields.${f.name}.${choiceKey(c)}`), `${f.name}.${c}`).toBeTypeOf("string");
      }
    }
    for (const c of ["unknown_tool", "no_file", "too_many_files", "too_large", "bad_type", "missing_field", "bad_request", "upstream", "unavailable", "network", "no_tables", "msg_missing_date"])
      expect(get(m, `errors.${c}`), c).toBeTypeOf("string");
  });

  it.each(Object.keys(all))("%s messages are valid ICU", (l) => {
    for (const k of keys(all[l])) {
      const v = get(all[l], k);
      for (const s of Array.isArray(v) ? v : [v as string]) {
        expect(() => new IntlMessageFormat(s, l), k).not.toThrow();
        // placeholders must survive translation
        const ph = (x: string) => [...x.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]).sort();
        const src = get(pt, k);
        if (typeof src === "string" && l !== "pt-BR") expect(new Set(ph(s)), `${l}:${k}`).toEqual(new Set(ph(src)));
      }
    }
  });
});
