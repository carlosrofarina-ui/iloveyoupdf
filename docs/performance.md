# Desempenho do site (fase 1)

Diagnóstico e otimização de velocidade do site `web/`, com números medidos antes e depois.
Queixa de origem: lentidão em `/pt-BR/remove-pages`.

## Metodologia

- **Antes**: o container de produção (`main`, porta 3080 na VPS). **Depois**: build de produção local
  (`next build`, `output: standalone`, `node server.js` como no Dockerfile) na porta 3999, com o mesmo Stirling.
- **Lighthouse 12**, perfis padrão: *mobile* (Moto G Power simulado, 4G lento, CPU 4×) e *desktop* (`--preset=desktop`).
  Três execuções por página e perfil, **alternando antes/depois** para que a carga da VPS afete os dois lados igualmente;
  a tabela mostra a execução mediana (nota de Perf das três entre parênteses).
  Script: `bash web/scripts/perf-lighthouse.sh <saída> 3 antes=http://127.0.0.1:3080 depois=http://127.0.0.1:3999`.
- **Tempo até a ferramenta ficar utilizável** (`node web/scripts/perf-tool-ready.mjs <base> <páginas>`): Chromium com CPU 4× mais lenta,
  abre `/pt-BR/remove-pages`, move o mouse, envia um PDF de texto com 60 ou 200 páginas e mede: grade de páginas na tela,
  primeira miniatura, todas as miniaturas visíveis, soma das tarefas longas e o tempo de um clique numa página até a seleção ser pintada
  (aproxima o INP). Duas execuções de cada lado, com o mesmo servidor e a mesma carga.
- Os números são de uma VPS compartilhada: variam ±3 pontos de Perf entre execuções. Por isso medianas e execuções alternadas.

## O que os números mostraram (antes)

| O quê | Medida |
|---|---|
| TTFB | 10–50 ms. O servidor não é o gargalo. |
| Compressão | **Já existia**: o Next comprime (gzip) toda resposta GET. A medição inicial sem `Content-Encoding` veio de um `HEAD` (`curl -I`), que não traz corpo. HTML de 100 KB vai como 23–30 KB. |
| Cache de `/_next/static` | Já era `public, max-age=31536000, immutable`. |
| Cache das imagens da marca (`/logo-*.png`, `/brand-symbol.png`) | `max-age=0`: revalidadas a cada página. |
| `/pt-BR/remove-pages` | 611 KiB, dos quais 345 KiB de JS: **pdf-lib (172 KiB gzip) baixado com a página**, antes de qualquer arquivo. CLS 0,06 (o bloco de SEO pulava quando a ferramenta montava sobre um placeholder de 192 px). |
| `/pt-BR/pdf-forms` | 618 KiB: pdf-lib também baixado com a página. |
| Logos | Os dois PNG (claro 37 KiB + escuro 29 KiB) baixados em toda página, um deles escondido. |
| Mensagens i18n | 40 KB do HTML são o JSON de mensagens; namespaces só de servidor (`seo`, `meta`, `footer`) iam junto. |
| Hero 3D (home) | three.js/R3F já carregava sob demanda (idle, só em aparelho capaz, fora com `prefers-reduced-motion`/economia de dados), mas o loop de render **continuava rodando com o hero fora da tela**. |
| Miniaturas (`remove-pages`) | Renderizadas todas, em sequência, ao abrir o PDF, inclusive as que nunca entram na tela; cada uma re-renderizava a grade inteira. |
| LCP mobile ~3,2–3,5 s | O elemento de LCP é texto (parágrafo do topo); ~85 % do tempo é *render delay* simulado (CSS + JS + fontes no caminho crítico com 4G lento), não espera de servidor nem de imagem. |

### Peso por rota (`next build`, First Load JS)

| Rota | Antes | Depois | Observação |
|---|---|---|---|
| Compartilhado por todas | 104 kB | 104 kB | React + Next + next-intl |
| `/[locale]` (home) | 135 kB | 135 kB | three.js/R3F fora desse número: chunk dinâmico só no idle em aparelho capaz |
| `/[locale]/[tool]` | 145 kB | 145 kB | Cada ferramenta pesada (páginas, editor, formulários, comparar, fluxos, markdown) é um chunk dinâmico próprio |
| chunk de `remove-pages` / `extract-pages` | + pdf-lib 172 kB gzip no carregamento | pdf-lib só na intenção de uso (mouse/teclado/arrastar) | |
| chunk de `pdf-forms` | + pdf-lib no carregamento | pdf-lib e pdf.js só na intenção de uso | |

## O que foi feito

1. **pdf-lib fora do carregamento** em remover/extrair páginas e em formulários: importado dinamicamente. Para não atrasar quem já vai soltar
   o arquivo, pdf.js (+ worker) e pdf-lib começam a baixar no **primeiro sinal de intenção** (mover o ponteiro, tocar, teclar, arrastar)
   — não no `load`, que é o que o Lighthouse e o usuário parado medem.
2. **Miniaturas sob demanda** (`PageTool`): cada célula pede a sua miniatura só quando está perto da tela (IntersectionObserver),
   uma por vez, **a de menor número primeiro** (`src/lib/pages/thumb-queue.ts`, com testes); páginas que saem da tela antes da vez não são desenhadas.
   As células são memoizadas e o clique tem identidade estável, então selecionar uma página não re-renderiza a grade toda.
   Testado e descartado: `canvas.toBlob` — o Chrome codifica o blob em fatias ociosas da main thread, que a grade ocupada não deixa sobrar (200 páginas: 7–11 s em vez de 3 s).
3. **Placeholders do tamanho real** de cada ferramenta enquanto o chunk carrega: CLS de `remove-pages` 0,060 → 0,001 e de `pdf-forms` 0,034 → 0,000.
4. **Logos e símbolo em WebP** (37+29+29 KiB PNG → 12+10+17 KiB). Os PNG continuam no `public/` (e-mail, JSON-LD, OG e app usam).
5. **Cache de uma semana** (`stale-while-revalidate` de um dia) para as imagens da marca no `public/` (`next.config.ts`).
6. **Mensagens do cliente sem namespaces só de servidor** (`src/i18n/client-messages.ts`, com teste que falha se um componente cliente passar a usá-los). Ganho pequeno (~2,5 KB de HTML bruto).
7. **Hero 3D pausado** (`frameloop="never"`) quando sai da tela ou a aba fica oculta.

Testado e revertido: pré-carregar só o subset `latin` das fontes. Menos arquivos pré-carregados, mas a descoberta tardia da fonte piorou o LCP simulado.

## Resultado (Lighthouse, mediana de 3)

Colunas: Perf (as 3 execuções) · A11y · FCP · LCP · TBT · CLS · TTFB · peso transferido · requisições.

| Lado | Página | Perfil | Perf | A11y | FCP | LCP | TBT | CLS | TTFB | Peso | Req. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| antes | pt-BR | mobile | 91 (87/91/93) | 100 | 0.9 s | 3.5 s | 108 ms | 0.002 | 11 ms | 420 KiB | 27 |
| depois | pt-BR | mobile | 94 (94/94/94) | 100 | 0.9 s | 3.0 s | 14 ms | 0.000 | 11 ms | 364 KiB | 26 |
| antes | pt-BR | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.001 | 7 ms | 438 KiB | 29 |
| depois | pt-BR | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.000 | 10 ms | 380 KiB | 28 |
| antes | pt-BR/remove-pages | mobile | 92 (91/92/93) | 100 | 0.9 s | 3.2 s | 85 ms | 0.060 | 34 ms | 611 KiB | 31 |
| depois | pt-BR/remove-pages | mobile | 96 (94/96/97) | 100 | 0.9 s | 2.8 s | 25 ms | 0.001 | 25 ms | 394 KiB | 29 |
| antes | pt-BR/remove-pages | desktop | 99 (99/99/99) | 100 | 0.3 s | 0.7 s | 0 ms | 0.056 | 30 ms | 628 KiB | 33 |
| depois | pt-BR/remove-pages | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.6 s | 0 ms | 0.008 | 45 ms | 411 KiB | 31 |
| antes | pt-BR/merge-pdf | mobile | 94 (93/94/95) | 100 | 1.0 s | 2.7 s | 151 ms | 0.000 | 132 ms | 433 KiB | 29 |
| depois | pt-BR/merge-pdf | mobile | 94 (94/94/94) | 100 | 1.0 s | 3.0 s | 77 ms | 0.000 | 78 ms | 388 KiB | 28 |
| antes | pt-BR/merge-pdf | desktop | 100 (99/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.011 | 33 ms | 451 KiB | 31 |
| depois | pt-BR/merge-pdf | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.010 | 35 ms | 405 KiB | 30 |
| antes | pt-BR/compress-pdf | mobile | 93 (93/93/93) | 100 | 0.9 s | 3.2 s | 56 ms | 0.002 | 38 ms | 433 KiB | 29 |
| depois | pt-BR/compress-pdf | mobile | 94 (91/94/95) | 100 | 0.9 s | 3.1 s | 26 ms | 0.000 | 24 ms | 388 KiB | 28 |
| antes | pt-BR/compress-pdf | desktop | 100 (99/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.011 | 28 ms | 451 KiB | 31 |
| depois | pt-BR/compress-pdf | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.6 s | 0 ms | 0.010 | 23 ms | 405 KiB | 30 |
| antes | pt-BR/pdf-forms | mobile | 93 (90/93/93) | 100 | 0.9 s | 3.0 s | 136 ms | 0.034 | 49 ms | 618 KiB | 31 |
| depois | pt-BR/pdf-forms | mobile | 95 (94/95/95) | 100 | 1.0 s | 2.1 s | 226 ms | 0.000 | 58 ms | 399 KiB | 29 |
| antes | pt-BR/pdf-forms | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.026 | 42 ms | 635 KiB | 33 |
| depois | pt-BR/pdf-forms | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.8 s | 0 ms | 0.000 | 33 ms | 416 KiB | 31 |

Resumo: em mobile, Perf 91–93 → 94–96 em todas as páginas; peso de `remove-pages` 611 → 394 KiB (−36 %) e de `pdf-forms`
618 → 399 KiB (−35 %); home 420 → 364 KiB; CLS das ferramentas ≤ 0,010. Desktop já estava em 99–100 e segue em 100.
O LCP mobile simulado (~3 s) ficou parecido nas páginas de ferramenta: é dominado por CSS/JS/fontes do layout compartilhado (React + Next
+ next-intl), que esta fase não mexeu. A11y segue 100.

## Tempo até a ferramenta ficar utilizável (`remove-pages`, CPU 4×)

Duas execuções de cada lado, mesmo servidor e mesma carga (ms).

| PDF | Lado | Grade na tela | 1ª miniatura | Miniaturas visíveis | Tarefas longas | Clique → seleção pintada |
|---|---|---|---|---|---|---|
| 60 págs | antes | 684 / 615 | 873 / 776 | 1919 / 1703 | 117 / 77 | 29 / 77 |
| 60 págs | depois | 573 / 596 | 875 / 923 | 1603 / 1652 | 123 / 80 | 51 / 38 |
| 200 págs | antes | 1327 / 1113 | 1754 / 1490 | 3586 / 3302 | 614 / 544 | 101 / 89 |
| 200 págs | depois | 775 / 1263 | 1321 / 1577 | 2797 / 3070 | 279 / 545 | 79 / 95 |

Leitura honesta: as miniaturas visíveis ficaram um pouco mais rápidas (~10–15 %) e a grade aparece antes,
mas a maior diferença não está nesta tabela: **antes**, depois das miniaturas visíveis, o navegador continuava
desenhando, em sequência, todas as outras páginas do PDF, ocupando a CPU enquanto o usuário já clicava; **agora** ele para e só
desenha o que entra na tela ao rolar.

## O que fica para o servidor (coordenador)

Nada é obrigatório. Compressão e cache imutável já vêm do Next. Quando o Caddy estiver na frente
(`infra/caddy/Caddyfile` no profile `proxy` ou `infra/caddy/host-site.caddy`), os dois já têm `encode zstd gzip`,
que passa a valer também para HEAD/HTTP/2. O HTML das páginas de ferramenta continua `no-store` de propósito
(`force-dynamic`, para `MAX_UPLOAD_MB` mudar sem rebuild); com TTFB de 10–50 ms isso não pesa.

## Como repetir

```sh
cd web && npm ci && npx next build
cp -r .next/static .next/standalone/.next/ && cp -r public .next/standalone/
(cd .next/standalone && PORT=3999 HOSTNAME=127.0.0.1 node server.js &)
bash scripts/perf-lighthouse.sh /tmp/lh 3 antes=http://127.0.0.1:3080 depois=http://127.0.0.1:3999
node scripts/perf-tool-ready.mjs http://127.0.0.1:3999 200
```

# Fase 2 — redesign com mais 3D, dentro do orçamento

O que mudou: hero 3D "documento vivo" (folhas impressas encenam as ferramentas em loop — leque → juntar → dividir → comprimir,
`src/lib/hero/choreo.ts` com testes — com o símbolo flutuando à frente, luz de contorno coral, partículas, parallax de mouse/giro;
rolar a página junta as folhas), ícones dos cartões de ferramenta que saltam em profundidade (translateZ) no tilt, e folhas impressas
derivando devagar ao fundo das páginas de ferramenta (só CSS). O 3D continua sob demanda, pausado fora da tela e com a aba oculta,
e estático com `prefers-reduced-motion`, sem WebGL, com economia de dados ou em aparelhos fracos.

Orçamento (Lighthouse, mediana de 3, mesma metodologia; exigido: mobile Perf ≥ 90, A11y 100, CLS < 0,05):

| Lado | Página | Perfil | Perf | A11y | FCP | LCP | TBT | CLS | TTFB | Peso | Req. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| fase2 | pt-BR | mobile | 94 (93/94/94) | 100 | 0.9 s | 3.1 s | 54 ms | 0.000 | 21 ms | 364 KiB | 26 |
| fase2 | pt-BR | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.8 s | 0 ms | 0.000 | 6 ms | 381 KiB | 28 |
| fase2 | pt-BR/remove-pages | mobile | 97 (95/97/97) | 100 | 0.9 s | 2.6 s | 39 ms | 0.001 | 44 ms | 395 KiB | 29 |
| fase2 | pt-BR/remove-pages | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.6 s | 0 ms | 0.008 | 32 ms | 411 KiB | 31 |
| fase2 | pt-BR/merge-pdf | mobile | 96 (95/96/96) | 100 | 0.8 s | 2.7 s | 58 ms | 0.000 | 25 ms | 389 KiB | 28 |
| fase2 | pt-BR/merge-pdf | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.010 | 28 ms | 405 KiB | 30 |
| fase2 | pt-BR/compress-pdf | mobile | 93 (89/93/93) | 100 | 0.9 s | 3.3 s | 43 ms | 0.000 | 36 ms | 389 KiB | 28 |
| fase2 | pt-BR/compress-pdf | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.010 | 27 ms | 405 KiB | 30 |
| fase2 | pt-BR/pdf-forms | mobile | 95 (93/95/99) | 100 | 0.9 s | 2.9 s | 24 ms | 0.003 | 31 ms | 400 KiB | 29 |
| fase2 | pt-BR/pdf-forms | desktop | 100 (100/100/100) | 100 | 0.3 s | 0.7 s | 0 ms | 0.000 | 24 ms | 416 KiB | 31 |

Capturas antes/depois (mobile e desktop, claro e escuro): `docs/screenshots/redesign/`.
