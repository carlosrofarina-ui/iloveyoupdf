# Limpeza e divisão de PDF — Implementation Plan

> **For agentic workers:** executado nativamente pelo worker (superpowers:executing-plans). Steps usam `- [ ]`.

**Goal:** 4 ferramentas novas no site e no app: `remove-blank-pages`, `remove-duplicate-pages`, `split-pdf-by-size`, `split-pdf-by-bookmarks`.

**Architecture:** Tudo no navegador/aparelho (sem upload): lógica pura em `web/src/lib/clean/*.ts` (testada no vitest) e espelhada em `android/.../app/clean/*.kt` (JUnit). pdf.js renderiza/extrai texto/lê o outline, pdf-lib monta os PDFs, `lib/scan/zip` empacota. No app: PdfRenderer + PdfBox-Android. Stirling (`/v1/misc/remove-blanks`, `split-by-size-or-count`, `split-pdf-by-chapters`) não é necessário: o processamento local dá a prévia, o aviso de página acima do limite e o erro "sem marcadores" com precisão e sem gastar o servidor.

**Tech Stack:** Next.js 15, next-intl, pdfjs-dist 6, pdf-lib, vitest, Playwright; Kotlin/Compose, PdfBox-Android.

## Global Constraints
- Paleta: #FF2D46, gradiente #FF6B5B→#FF2D46 (`hero-wash`), marinho #1B2539 (`ink`); claro/escuro; RTL (classes lógicas `ms-/me-/start/end`).
- Textos em overlay `web/messages/clean/<30 locales>.json`; pt-BR/es/en revisados à mão.
- `ToolCatalogTest` exige mesmo catálogo (38 → 42), mesmo grupo/min/max/out.
- Sem build Docker, sem Gradle local; CI Android. Rebase no main antes do PR.

## Review Focus
- Página escaneada com ruído/manchas e bordas escuras → não pode ser marcada como "com conteúdo" no nível médio; página com 1 linha de texto real não pode ser marcada em branco. (teste `blank.test`: ruído esparso + borda vs. linha de texto)
- PDF sem texto (escaneado) com páginas iguais → duplicadas por hash visual (dHash), não por texto vazio igual. (teste dupes: textos vazios não agrupam)
- Página sozinha maior que o limite → fica em parte própria e gera aviso com o número da página. (teste size)
- Marcadores apontando para a mesma página / fora de ordem / páginas antes do 1º marcador → sem PDFs vazios, capa vira parte própria. (teste bookmarks)
- Títulos com `/`, `:`, emojis, repetidos → nomes de arquivo válidos e únicos. (teste bookmarks)

---

### Task 1: lógica pura (web) — `lib/clean/{blank,dupes,size,bookmarks}.ts` + `tests/clean.test.ts`
- `inkRatio(rgba: Uint8ClampedArray, w, h): number` — fundo = percentil 90 da luminância; tinta = lum < fundo−48; ignora margem de 4%; descarta pixels de tinta isolados (sem vizinho de tinta 3×3).
- `SENSITIVITY = { low: 0.0005, medium: 0.002, high: 0.008 }`; `isBlank(ratio, textChars, level)` — texto com ≥3 caracteres não-espaço nunca é branco.
- `normText(s)`, `dHash(gray9x8: Uint8Array): bigint`, `hamming(a,b)`, `duplicateGroups(pages: {text: string; hash: bigint}[]): number[][]` — texto normalizado ≥ 20 chars agrupa por igualdade; abaixo disso, por hamming ≤ 4.
- `planBySize(pageSizes: number[], limit: number): { chunks: number[][]; oversized: number[] }` — guloso.
- `flattenOutline(items, depth=1) → {title, level, page}[]`, `chapterRanges(marks, level, total) → {title, start, end}[]`, `fileNames(ranges, base) → string[]`.
- [ ] testes falhando → implementar → verde → commit.

### Task 2: UI web — `components/CleanTool.tsx` (runner `"clean"`), `lib/clean/browser.ts`, tools.ts, page.tsx, ToolLoaders, icons, request.ts OVERLAYS, seo test, mensagens 30 idiomas
- [ ] tools.ts: 4 entradas grupo `organize`, runner `clean`, out pdf/pdf/zip/zip.
- [ ] Split por tamanho valida cada parte pelo tamanho real salvo (bissecta parte que passar).
- [ ] e2e `e2e/clean.spec.ts` com PDFs gerados por pdf-lib no teste.
- [ ] lint, tsc, vitest, next build, Playwright, e2e-tools.sh.

### Task 3: app — `app/clean/CleanPdf.kt` (lógica espelhada + PdfBox), `ui/clean/CleanScreen.kt` + ViewModel, ToolCatalog (rota `clean_pdf/{tool}`), ToolText ícones, DocsNavGraph, Manifest App Links, gen_tool_strings (overlay clean), strings_clean.xml pt/es/en, `CleanPdfTest`, ToolCatalogTest 42.
- [ ] CI Android verde.
