import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { clientMessages, SERVER_ONLY } from "@/i18n/client-messages";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : []; });

describe("clientMessages", () => {
  it("drops server-only namespaces and keeps the rest untouched", () => {
    const all = { nav: { home: "Início" }, seo: { tagline: "x" }, meta: { title: "t" }, footer: { a: "b" }, tools: { x: { name: "X" } } };
    expect(clientMessages(all)).toEqual({ nav: { home: "Início" }, tools: { x: { name: "X" } } });
    expect(all.seo).toBeDefined(); // input not mutated
  });

  it("no client component reads a server-only namespace", () => {
    const client = files(join(__dirname, "../src")).filter((f) => readFileSync(f, "utf8").includes('"use client"'));
    for (const ns of SERVER_ONLY) {
      const re = new RegExp(`["'\`]${ns}[."'\`]`);
      const users = client.filter((f) => re.test(readFileSync(f, "utf8")));
      expect(users, `client files using "${ns}"`).toEqual([]);
    }
  });
});
