# Ferramentas iloveyoupdf → API Stirling-PDF

Base (rede interna do compose): `STIRLING_URL=http://stirling:8080`, prefixo `/api/v1`.
Versão verificada: **Stirling-PDF 3.5.0** (`stirlingtools/stirling-pdf:latest`, 2026-12-11).
Todas as chamadas são `POST` `multipart/form-data`; o arquivo vai no campo `fileInput`
(repetido quando aceita vários). Sem autenticação (login desativado; só a rede interna acessa).
Erros voltam como JSON (`400/413/422/500`).

Status = verificado com `curl` real contra o container (ver `scripts/smoke-api.sh`, que também
confere o conteúdo: nº de páginas, texto presente/ausente, tipo do arquivo).

| # | Ferramenta | Endpoint | Campos do form (exemplo testado) | Retorno | Status |
|---|---|---|---|---|---|
| 1 | Mesclar | `/api/v1/general/merge-pdfs` | `fileInput` (N×), `sortType=orderProvided`, `removeCertSign=true`, `generateToc=false` | `application/pdf` | ✅ |
| 2 | Dividir | `/api/v1/general/split-pages` | `fileInput`, `pageNumbers=1,2` (divide **após** as páginas listadas; aceita `all`, intervalos `1-3`, `2n+1`) | `application/zip` (um PDF por parte) | ✅ |
| 3 | Comprimir | `/api/v1/misc/compress-pdf` | `fileInput`, `optimizeLevel=1..9` (5), `linearize`, `normalize`, `grayscale` (bools obrig.), opc. `expectedOutputSize=2MB` | `application/pdf` | ✅ |
| 4 | PDF→Word | `/api/v1/convert/pdf/word` | `fileInput`, `outputFormat=docx\|odt` | `.docx` (zip OOXML) | ✅ |
| 5 | PDF→PowerPoint | `/api/v1/convert/pdf/presentation` | `fileInput`, `outputFormat=pptx\|ppt\|odp` | `.pptx` | ✅ |
| 6 | PDF→Excel | `/api/v1/convert/pdf/xlsx` | `fileInput`, `pageNumbers=all` | `.xlsx`; **204 sem corpo se o PDF não tem tabelas** (extração tabular) — UI deve tratar | ✅ |
| 7 | Word→PDF | `/api/v1/convert/file/pdf` | `fileInput` (.docx/.doc/.odt/.rtf/.txt) | `application/pdf` | ✅ |
| 8 | PowerPoint→PDF | `/api/v1/convert/file/pdf` | `fileInput` (.pptx/.ppt/.odp) | `application/pdf` | ✅ |
| 9 | Excel→PDF | `/api/v1/convert/file/pdf` | `fileInput` (.xlsx/.xls/.ods/.csv) | `application/pdf` | ✅ |
| 10 | PDF→JPG | `/api/v1/convert/pdf/img` | `fileInput`, `imageFormat=jpg`, `singleOrMultiple=multiple\|single`, `colorType=color`, `dpi=100..300`, opc. `pageNumbers` | `multiple` → `application/zip` de JPGs (1 página → `image/jpeg`); `single` → uma imagem alta | ✅ |
| 11 | Imagem→PDF | `/api/v1/convert/img/pdf` | `fileInput` (N× jpg/png/…), `fitOption=maintainAspectRatio\|fillPage\|fitDocumentToImage`, `colorType=color`, `autoRotate=false` | `application/pdf` (1 página por imagem) | ✅ |
| 12 | HTML→PDF | `/api/v1/convert/html/pdf` | `fileInput` (.html ou .zip com assets), `zoom=1` | `application/pdf` | ✅ |
| 13 | Números de página | `/api/v1/misc/add-page-numbers` | `fileInput`, `fontType=helvetica`, `position=1..9` (8=rodapé centro), `customText={n}/{total}`, opc. `startingNumber`, `pagesToNumber`, `fontSize`, `customMargin` | `application/pdf` | ✅ |
| 14 | Marca d'água | `/api/v1/security/add-watermark` | `fileInput`, `watermarkType=text\|image`, `watermarkText` ou `watermarkImage` (arquivo), `opacity=0.3`, `fontSize`, `rotation`, `customColor` | `application/pdf` | ✅ |
| 15 | Girar | `/api/v1/general/rotate-pdf` | `fileInput`, `angle=0\|90\|180\|270` | `application/pdf` | ✅ |
| 16 | Desbloquear | `/api/v1/security/remove-password` | `fileInput`, `password` | `application/pdf` | ✅ |
| 17 | Proteger | `/api/v1/security/add-password` | `fileInput`, `password` (abertura), `ownerPassword`, `keyLength=256`, opc. `prevent*` (bools) | `application/pdf` (AES-256) | ✅ |
| 18a | Organizar páginas | `/api/v1/general/rearrange-pages` | `fileInput`, `customMode=CUSTOM` + `pageNumbers=3,1,2` (ou `REVERSE_ORDER`, `DUPLEX_SORT`, …) | `application/pdf` | ✅ |
| 18b | Remover páginas | `/api/v1/general/remove-pages` | `fileInput`, `pageNumbers=2` (lista/intervalos) | `application/pdf` | ✅ |
| 19 | Reparar | `/api/v1/misc/repair` | `fileInput` | `application/pdf` | ✅ |
| 20a | Assinar (digital) | `/api/v1/security/cert-sign` | `fileInput`, `certType=PKCS12`, `p12File`, `password`, `showSignature=true`, `showLogo=false`, `name`, `reason`, `location`, `pageNumber` (também `PEM`: `privateKeyFile`+`certFile`) | `application/pdf` assinado (PAdES, `/ByteRange`) | ✅ |
| 20b | Assinar (visual: desenho/imagem) | `/api/v1/misc/add-image` | `fileInput`, `imageFile` (PNG da assinatura), `x`, `y`, `everyPage=false` | `application/pdf` | ✅ |
| 21 | Extrair texto | `/api/v1/convert/pdf/text` | `fileInput`, `outputFormat=txt\|rtf` | `text/plain` / RTF | ✅ |
| 22 | OCR | `/api/v1/misc/ocr-pdf` | `fileInput`, `languages` (N×: `por`,`eng`,`spa`), `ocrType=skip-text\|force-ocr\|Normal`, `ocrRenderType=sandwich\|hocr`, opc. `deskew`, `rotatePages`, `sidecar` | `application/pdf` pesquisável (zip se `sidecar=true`) | ✅ |
| 23 | PDF→PDF/A | `/api/v1/convert/pdf/pdfa` | `fileInput`, `outputFormat=pdfa-2b` (também `pdfa-1`, `pdfa-3b`, `pdfa-2a`…) | `application/pdf` (com `pdfaid`) | ✅ |
| 24 | Recortar | `/api/v1/general/crop` | `fileInput`, `x`, `y`, `width`, `height` (pontos PDF, origem canto inf. esq.), opc. `autoCrop=true`, `removeDataOutsideCrop`, `pageNumbers` | `application/pdf` | ✅ |
| 25 | Comparar | — **não existe endpoint** no Stirling 3.5 (a comparação do Stirling roda no navegador). Alternativa: o `web` extrai texto dos dois PDFs com `/api/v1/convert/pdf/text` e faz o diff no servidor/cliente | `text/plain` ×2 → diff no app | ❌ (endpoint) / ✅ (base de texto testada) |
| 26 | Redigir (tarjar) | `/api/v1/security/auto-redact` | `fileInput`, `listOfText` (um termo por linha), `useRegex`, `wholeWordSearch`, `redactColor=#000000`, `customPadding=0`, `convertPDFToImage=true` (recomendado: remove o texto de fato) | `application/pdf` | ✅ |
|    | Redigir manual (áreas) | `/api/v1/security/redact` | `fileInput`, `redactions` (lista de `{x,y,width,height,page}`), `convertPDFToImage`, `pageRedactionColor` | `application/pdf` | não testado (UI de seleção ainda não existe) |

## Notas para o `web`

- Download: o nome do arquivo vem em `Content-Disposition`; propague-o.
- Uploads: limite configurado por `STIRLING_MAX_FILE_MB` (default 100 MB).
- Conversões LibreOffice (Word/PPT/Excel) e OCR são as mais lentas (segundos); timeouts ≥ 120 s.
- O Stirling processa uma conversão LibreOffice por vez por padrão; enfileire no `web` se houver carga.
- Ferramentas extra disponíveis sem custo: `misc/auto-rotate-pdf`, `misc/remove-blanks`, `misc/flatten`,
  `general/scale-pages`, `misc/extract-images`, `misc/update-metadata`, `security/sanitize-pdf`,
  `convert/pdf/markdown`, `convert/markdown/pdf`. Spec OpenAPI completa: `GET /v1/api-docs`.

## Endpoints próprios do `web` para o app (v2)

Base pública: `https://iloveyoupdf.org`. Sem autenticação. Limite por IP do Caddy (`RATE_LIMIT_*`)
vale para `/api/tools/*` e `/api/translate-text`. Erros: JSON `{ "error": "<código>" }`.

### Traduzir PDF — `POST /api/tools/translate` (alias usado pelo site: `/api/tools/translate-pdf`)

Tradução local com **LibreTranslate** (serviço `libretranslate`, só rede interna; idiomas `pt`, `en`, `es`).
O `web` extrai o texto de cada página (pdf.js), agrupa em blocos (linhas próximas, mesma fonte),
traduz em lotes de até 4.000 caracteres e escreve a tradução **na mesma caixa** de cada bloco
(retângulo branco por cima do original + Helvetica no maior tamanho que caiba). Imagens e vetores ficam.
PDFs só com imagem (escaneados) não têm texto: rode OCR antes.

| Campo (multipart) | Valores | Padrão |
|---|---|---|
| `fileInput` | 1 PDF (≤ `MAX_UPLOAD_MB`, ≤ `TRANSLATE_MAX_PAGES` páginas = 50) | — |
| `sourceLang` | `auto` \| `pt` \| `en` \| `es` | `auto` |
| `targetLang` | `pt` \| `en` \| `es` | `en` |

Retorno `200 application/pdf`, `Content-Disposition: attachment; filename="<nome>-<alvo>.pdf"`.
Erros: `400 no_file|bad_request`, `413 too_large` (tamanho ou páginas), `422 bad_type` (não é PDF/ilegível),
`502 upstream`, `503 unavailable` (LibreTranslate fora/iniciando).

```sh
curl -F fileInput=@doc.pdf -F sourceLang=pt -F targetLang=en https://iloveyoupdf.org/api/tools/translate -o doc-en.pdf
```

### Traduzir texto — `POST /api/translate-text` (usado por "Traduzir foto" no app)

JSON `{ "text": "...", "source": "auto"|"pt"|"en"|"es", "target": "pt"|"en"|"es" }` (≤ `TRANSLATE_MAX_CHARS` = 20.000).
Quebras de linha são preservadas (cada linha é traduzida separadamente).
Retorno `200 { "text": "...", "source": "pt", "target": "en" }`. Erros como acima.

```sh
curl -H 'content-type: application/json' -d '{"text":"Bom dia","source":"pt","target":"en"}' https://iloveyoupdf.org/api/translate-text
```
## Contas, histórico e pedidos de assinatura (v2)

Autenticação por cookie de sessão (Auth.js, `/api/auth/*`). Toda rota que grava exige mesma origem
(`Origin` igual ao host); um app nativo deve chamar pelo WebView logado ou ganhar um token próprio no futuro.
Com contas desligadas (`DATABASE_URL` vazio) estas rotas respondem `404 accounts_disabled`. Erros: `{ "error": "<código>" }`.

| Método e rota | Corpo | Retorno |
|---|---|---|
| `GET /api/account/me` | — | `{ enabled, google, user: {id,name,email} \| null }` |
| `POST /api/account/register` | JSON `{ name?, email, password }` | `201`; `400 invalid_email\|weak_password`, `409 email_taken`, `429 rate_limited` |
| `POST /api/auth/callback/credentials` | form `email`, `password`, `csrfToken` (de `GET /api/auth/csrf`) | cookie de sessão (fluxo padrão do Auth.js) |
| `GET /api/history?q=&folder=<id\|none>` | — | `{ files[], folders[], usage, quota, cloud: {enabled[], connected[]} }`; `q` busca no nome e no texto extraído (`snippet`) |
| `POST /api/history` | multipart `file`, `tool?`, `folderId?` | `201 { file }`; `413 quota_exceeded` (`{quota}`) ou `too_large` |
| `GET /api/history/:id` | — | o arquivo (`attachment`) |
| `PATCH /api/history/:id` | JSON `{ name?, folderId?: id\|null }` | `{ ok }` |
| `DELETE /api/history/:id` | — | `204` |
| `GET/POST /api/history/folders` | POST JSON `{ name }` | `{ folders }` / `201 { folder }`, `409 exists` |
| `DELETE /api/history/folders/:id` | — | `204`; os arquivos voltam para a raiz |
| `GET /api/cloud/:provider/connect` | — | redirect OAuth (`gdrive`\|`dropbox`; `404` se não configurado) |
| `POST /api/cloud/:provider/export` | JSON `{ fileId }` | `{ ok }`; `409 not_connected` |
| `GET /api/sign-requests` | — | `{ requests[] }` (status `pending\|signed\|expired`, hashes, assinante) |
| `POST /api/sign-requests` | multipart `file` (PDF), `fields` (JSON `[{page,x,y,w,h}]`, frações da página exibida, origem no topo-esquerda), `days` (1–30) | `201 { request }` com `token`; link público `/<idioma>/s/<token>` |
| `GET /api/sign-requests/:id?download=signed\|original` | — | PDF (assinado = com página de auditoria); `409 not_signed` |
| `DELETE /api/sign-requests/:id` | — | `204` |
| `GET /api/sign/:token` (público) | — | `{ fileName, status, expiresAt, fields }` |
| `GET /api/sign/:token/file` (público) | — | PDF original enquanto `pending`; senão `410` |
| `POST /api/sign/:token` (público) | multipart `name` (2–120), `signature` (PNG ≤ 2 MB) | `{ ok }`; `409 already_signed`, `410 expired`, `400 bad_name\|bad_signature`, `429` |
