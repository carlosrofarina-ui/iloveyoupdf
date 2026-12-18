# Licenças de bibliotecas de terceiros (conversões de imagem)

Registro das bibliotecas usadas pelas conversões HEIC/WebP/TIFF/PDF→PNG/SVG, conferidas antes de entrar no projeto.
Regra do projeto: nada GPL/AGPL no site nem no app; LGPL só como biblioteca separada e substituível.

| Biblioteca | Versão | Licença | Onde | Como é usada |
|---|---|---|---|---|
| [libheif-js](https://github.com/catdad-experiments/libheif-js) (libheif + libde265 em WASM) | 1.23.7 | **LGPL-3.0** | site (HEIC → PDF/JPG) | Arquivo **sem modificação** `libheif-wasm/libheif-bundle.mjs`, copiado para `public/vendor/libheif/` no build (`web/scripts/copy-vendor.mjs`, `prebuild`/`predev`) junto com o `LICENSE`, e carregado sob demanda com `import()` só quando alguém abre um HEIC. Não é embutido no bundle do Next: continua sendo uma biblioteca separada que o usuário pode substituir por outra versão compatível (o mesmo caminho/arquivo), como a LGPL-3.0 §4 exige. Fonte: npm `libheif-js` / GitHub acima. |
| [UTIF.js](https://github.com/photopea/UTIF.js) (`utif2`) | 4.1.0 | MIT | site (TIFF → PDF) | Decodifica TIFF (LZW, Deflate, PackBits, JPEG, CCITT G3/G4) e páginas múltiplas, no navegador. |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | já no projeto | Apache-2.0 | site (PDF → PNG/SVG) | Renderização das páginas e camada de texto. |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | já no projeto | MIT | site (imagens → PDF) | Monta o PDF (uma página por imagem). |
| PdfBox-Android | já no projeto | Apache-2.0 | app (PDF → SVG) | Posições do texto para o SVG. |
| Android `ImageDecoder` / `BitmapFactory` / `PdfRenderer` / `PdfDocument` | sistema | — | app | HEIC (Android 9+), WebP, render de páginas, montagem do PDF. |
| Stirling-PDF 3.5.0 | servidor | MIT (edição usada) | app (TIFF → PDF) | `POST /api/v1/convert/img/pdf` pelo proxy `/api/tools/tiff-to-pdf`: o Android não decodifica TIFF. |

## Descartadas

- **heic2any** (MIT no npm, mas embute libheif LGPL compilado junto, sem atualização desde 2020) e **heic-to** (LGPL-3.0, 26 MB): preferimos o libheif-js oficial servido como arquivo separado.
- **PDF → SVG vetorial**: o backend SVG do pdf.js foi removido (v4+); `pdf2svg` usa poppler/cairo (**GPL**); MuPDF/mupdf.js é **AGPL**; Inkscape é GPL. Não há caminho leve, vetorial e de licença compatível.
  **Limitação assumida**: cada SVG gerado contém a página renderizada como imagem PNG (144 dpi) e, por cima, o **texto real** em `<text>` transparente nas mesmas posições (selecionável e pesquisável). Desenhos e formas não viram vetores editáveis. O aviso aparece na própria ferramenta.

## Outras limitações

- HEIC no app exige Android 9 (API 28); abaixo disso a tela orienta usar o site. Em HEIC com várias imagens (rajadas), o app converte a imagem principal (`ImageDecoder`); o site converte todas.

## CAD local — DXF ASCII e PDF vetorial

A leitura e a escrita DXF são implementações próprias em TypeScript e Kotlin. Não foi adicionada nenhuma biblioteca de CAD. O arquivo é processado localmente.

| Dependência existente | Versão conferida | Licença e origem | Uso |
|---|---|---|---|
| pdf-lib | 1.17.1 | [MIT](https://github.com/Hopding/pdf-lib/blob/master/LICENSE.md), conferida no LICENSE.md instalado | Desenho de páginas vetoriais e reabertura do resultado no navegador |
| pdfjs-dist | 6.5.438 | [Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE), conferida no LICENSE instalado | Operadores gráficos e texto da página escolhida |
| PdfBox-Android | 2.0.27.0 | [Apache-2.0](https://repo.maven.apache.org/maven2/com/tom-roush/pdfbox-android/2.0.27.0/pdfbox-android-2.0.27.0.pom), conferida no POM | Leitura e escrita PDF no aparelho, com PDFGraphicsStreamEngine e PDPageContentStream |

### Escopo do desenho

Leitura 2D de DXF ASCII R12 a 2018. Na ausência de unidade, uma unidade equivale a um milímetro. Curvas são aproximadas por segmentos vetoriais. Hachuras simples usam preenchimento sólido e o texto usa uma fonte padrão, sem reproduzir estilos CAD. A escala automática centraliza com margem de 5 mm. Para preservar medidas, selecione papel ajustado e 1:1. Na volta, o DXF 2000 usa camadas C_RRGGBB por cor. Imagens, recortes complexos e preenchimentos do PDF não são reconstruídos como objetos CAD. Um PDF que só contém imagem não fornece geometria.
