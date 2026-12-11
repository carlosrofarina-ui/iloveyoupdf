# iloveyoupdf — site (Next.js)

Next 15 (App Router) + next-intl + Tailwind 4. Ferramentas pesadas passam por `/api/tools/<tool>` (Stirling-PDF); as leves rodam no navegador (pdf-lib / pdf.js).

```bash
npm ci
npm run dev          # http://localhost:3000
npx vitest run       # unitários
BASE_URL=http://localhost:3000 npx playwright test   # e2e contra um servidor rodando
```

## Idiomas

30 idiomas em `messages/*.json`, listados em `src/i18n/locales.ts` (nome nativo, nome em inglês e `rtl`).
Árabe (`ar`) e hebraico (`he`) usam `dir="rtl"`; o layout usa propriedades lógicas do Tailwind (`ms-*`, `pe-*`, `start-*`…), então prefira-as a `ml-*`/`left-*`.

Chave que faltar num idioma cai no inglês (`src/i18n/request.ts`). `tests/i18n.test.ts` exige que todo idioma tenha as mesmas chaves e os mesmos `{placeholders}` do pt-BR, com ICU válido.

> ⚠️ **Revisão nativa pendente.** pt-BR, es e en foram escritos por humanos. Os outros 27 idiomas (fr, de, it, nl, pl, tr, ru, uk, ar, hi, ja, ko, zh-CN, zh-TW, id, vi, th, ms, sv, da, no, fi, cs, ro, hu, el, he) foram traduzidos por IA e **precisam de revisão por falantes nativos** antes de serem considerados finais. Correções são bem-vindas: edite o `messages/<idioma>.json` correspondente.

## Ferramentas no navegador (pacote v3)

- **Remover páginas / Extrair páginas** (`src/components/PageTool.tsx`, `src/lib/pages/`): miniaturas pdf.js, seleção por clique ou intervalo (`1,3-5`), saída com pdf-lib; extrair gera um PDF ou um ZIP com um PDF por página.
- **PDF → Markdown** (`src/components/MarkdownTool.tsx`, `src/lib/markdown/`): heurísticas sobre o texto do pdf.js (títulos por tamanho de fonte, listas, tabelas simples por colunas, links das anotações). Gera `.md` e prévia renderizada com HTML seguro.
- **Celular → computador** (`src/components/PhoneRelay.tsx`, `src/lib/relay/`, `src/app/api/relay/`): ver [docs/site-v3.md](../docs/site-v3.md).
