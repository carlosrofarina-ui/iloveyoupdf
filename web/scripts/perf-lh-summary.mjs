// Linha de tabela Markdown com a mediana (pela nota de performance) de vários relatórios JSON do Lighthouse.
// Uso: node scripts/perf-lh-summary.mjs <rótulo> <página> <perfil> <relatório.json>...
import { readFileSync } from "fs";

const [label, page, profile, ...files] = process.argv.slice(2);
const runs = files.map((f) => JSON.parse(readFileSync(f, "utf8"))).filter((r) => r.categories?.performance?.score != null);
if (!runs.length) { console.log(`| ${label} | ${page} | ${profile} | falhou |`); process.exit(0); }
runs.sort((a, b) => a.categories.performance.score - b.categories.performance.score);
const r = runs[Math.floor(runs.length / 2)];
const a = r.audits;
const ms = (k) => `${(a[k].numericValue / 1000).toFixed(1)} s`;
const kib = Math.round(a["total-byte-weight"].numericValue / 1024);
const scores = runs.map((x) => Math.round(x.categories.performance.score * 100)).join("/");
console.log(`| ${label} | ${page} | ${profile} | ${Math.round(r.categories.performance.score * 100)} (${scores}) | ${Math.round(r.categories.accessibility.score * 100)} | ${ms("first-contentful-paint")} | ${ms("largest-contentful-paint")} | ${Math.round(a["total-blocking-time"].numericValue)} ms | ${a["cumulative-layout-shift"].numericValue.toFixed(3)} | ${Math.round(a["server-response-time"].numericValue)} ms | ${kib} KiB | ${a["network-requests"].details.items.length} |`);
