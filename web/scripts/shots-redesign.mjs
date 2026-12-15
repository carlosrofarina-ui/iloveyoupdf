// Capturas do redesign (fase 2): home e uma ferramenta, mobile e desktop, claro e escuro.
// Uso: node scripts/shots-redesign.mjs <base> <pasta-de-saída> [prefixo]
import { chromium } from "@playwright/test";

const [base = "http://127.0.0.1:3999", out = "shots", prefix = ""] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
for (const [dev, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: theme });
    const page = await ctx.newPage();
    for (const path of ["pt-BR", "pt-BR/merge-pdf"]) {
      await page.goto(`${base}/${path}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(path === "pt-BR" ? 6000 : 800); // let the 3D hero start and move
      await page.screenshot({ path: `${out}/${prefix}${path.replace("/", "_")}_${dev}_${theme}.png` });
    }
    await ctx.close();
  }
}
await browser.close();
