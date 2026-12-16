# PDF→Word / PDF→PowerPoint "arquivo inválido" no e2e (dez/2026)

## Sintoma
`web/scripts/e2e-tools.sh` falhava de forma intermitente em `pdf-to-word` ou `pdf-to-powerpoint`
com `content check: zhas ... word/document.xml` (ou `ppt/`), logo depois de um `PASS` com HTTP 200 e magic `PK`.

## Investigação
- 6×2 conversões em série e 16 em paralelo contra a produção (`:3080`): todas 200, zip válido
  (`word/document.xml` / 18 entradas `ppt/`), 4–12 KB, 30–400 ms.
- Stirling 3.5.0 isolado (mesma imagem, a frio): 20 conversões, todas válidas. A conversão é nativa e leva
  milissegundos; não há LibreOffice nem tempo limite envolvidos.
- `docker compose logs stirling` (96 h): nenhum erro de conversão; só os `E004` de senha errada que o próprio e2e provoca.
- Com o proxy já validando o zip antes de responder, o e2e **continuou** falhando (2 de 3 execuções), ou seja, o
  arquivo estava correto e quem falhava era o teste.
- Instrumentando `zhas`: `DIAG unzip=141 grep=0 size=11677`.

## Causa raiz
O script roda com `set -o pipefail` e fazia `unzip -l "$f" | grep -qiE ...`. O `grep -q` sai no primeiro acerto;
se o `unzip` ainda tem linhas a escrever, morre com SIGPIPE (141) e o `pipefail` torna a pipeline falsa
mesmo com o padrão encontrado. É uma corrida: fica mais frequente com a máquina ocupada (vários workers em paralelo),
o que explica "antes era raro". O `has()` (`pdftotext | grep -qi`) tinha o mesmo defeito.

## Correção
1. Teste: `has()` e `zhas()` usam `grep ... >/dev/null` (lê toda a entrada), sem `-q`.
2. Proxy (defesa em profundidade, `web/src/lib/proxy.ts`): saídas docx/pptx/xlsx são lidas inteiras e validadas
   (zip completo com diretório central + `word/document.xml`, `ppt/` ou `xl/`) antes do 200. Uma nova tentativa em
   erro de rede, 5xx ou corpo inválido; 4xx não repete. Falhando as duas, responde `502 {"error":"upstream"}`
   (mensagem "O processamento falhou. Tente de novo em instantes."), nunca 200 com arquivo quebrado. A resposta passa a ter
   `content-type` correto do Office e `content-length`. Falhas são registradas (`[proxy] ... status/type/bytes/head`).

## Prova (stack local: `next dev` do worktree + Stirling 3.5.0 isolado)
- Antes da correção do teste: 1ª e 2ª execuções `passed: 29 failed: 1`.
- Depois: 6 execuções seguidas `passed: 30 failed: 0`; laço de 20 PDF→Word + 20 PDF→PowerPoint: 0 falhas.
- `npx vitest run`: 458 testes passando (5 novos em `tests/proxy-office.test.ts`).

## Deploy
Só rebuild do serviço `web` (`docker compose up -d --build web`). Nenhuma mudança no compose nem no Stirling.
