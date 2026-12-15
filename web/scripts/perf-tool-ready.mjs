// Mede o tempo até a ferramenta ficar utilizável depois de soltar um PDF (docs/performance.md).
// Uso: node scripts/perf-tool-ready.mjs [base=http://127.0.0.1:3999] [páginas=60]
// Abre /pt-BR/remove-pages com CPU 4x mais lenta, envia um PDF de N páginas e registra:
//  - grid: grade de páginas aparece (já dá para selecionar por clique/intervalo)
//  - first: primeira miniatura desenhada
//  - visible: todas as miniaturas visíveis na tela desenhadas
//  - longTasks: soma das tarefas longas (>50 ms) na main thread do envio até "visible"
//  - click: clique numa página logo depois -> até a seleção aparecer pintada (aproxima o INP)
import { chromium } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";

const base = process.argv[2] ?? "http://127.0.0.1:3999";
const pages = Number(process.argv[3] ?? 60);

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= pages; i++) {
  const p = doc.addPage([595, 842]);
  for (let l = 0; l < 40; l++) p.drawText(`Página ${i} — linha ${l} — lorem ipsum dolor sit amet`, { x: 40, y: 800 - l * 19, size: 11, font });
}
const pdf = Buffer.from(await doc.save());

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
await page.goto(`${base}/pt-BR/remove-pages`, { waitUntil: "networkidle" });
await page.evaluate(() => {
  window.__lt = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration - 50; }).observe({ type: "longtask" });
});
// a real user moves the pointer before picking a file (this warms pdf.js; see PageTool)
await page.mouse.move(400, 400);
await page.waitForTimeout(1500);
const t0 = Date.now();
await page.getByTestId("file-input").setInputFiles({ name: "teste.pdf", mimeType: "application/pdf", buffer: pdf });
await page.getByTestId("page-grid").waitFor();
const grid = Date.now() - t0;
await page.waitForSelector('[data-testid="page-grid"] img');
const first = Date.now() - t0;
await page.waitForFunction(() => {
  const imgs = [...document.querySelectorAll('[data-testid="page-grid"] li')].filter((li) => li.getBoundingClientRect().top < innerHeight);
  return imgs.length > 0 && imgs.every((li) => li.querySelector("img"));
}, null, { timeout: 120000 });
const visible = Date.now() - t0;
const longTasks = Math.round(await page.evaluate(() => window.__lt));
// click a page right away (the user starts selecting while thumbnails are still being drawn)
const click = await page.evaluate(() => new Promise((ok) => {
  const b = document.querySelector('[data-testid="page-grid"] li:nth-child(3) button');
  const t = performance.now();
  b.click();
  const check = () => (b.getAttribute("aria-pressed") === "true" ? requestAnimationFrame(() => ok(Math.round(performance.now() - t))) : requestAnimationFrame(check));
  check();
}));
console.log(JSON.stringify({ pages, grid, first, visible, longTasks, click }));
await browser.close();
