export type GroupId = "organize" | "optimize" | "toPdf" | "fromPdf" | "edit" | "security";
export const GROUPS: GroupId[] = ["organize", "optimize", "toPdf", "fromPdf", "edit", "security"];

export type Field =
  | { name: string; kind: "select"; choices: string[]; default: string }
  | { name: string; kind: "text" | "password" | "number"; default?: string; required?: boolean; send?: string };

export type Runner = "server" | "browser" | "compare" | "sign" | "scan" | "pages" | "markdown" | "edit" | "flow" | "forms" | "invoice" | "danfe" | "sanitize" | "mdpdf" | "csv" | "convert" | "clean" | "cad";

export interface Tool {
  id: string;
  group: GroupId;
  /** accept attribute for the file input */
  accept: string;
  /** min/max files */
  min: number;
  max: number;
  runner: Runner;
  fields: Field[];
  /** Stirling-PDF endpoint (server runner only) */
  endpoint?: string;
  /** fixed fields sent to Stirling */
  fixed?: Record<string, string>;
  /** extension of the result when upstream gives no file name */
  out: string;
}

const PDF = "application/pdf,.pdf";
const IMG = "image/jpeg,image/png,image/webp,image/gif,image/bmp,.jpg,.jpeg,.png,.webp";
const HEIC = "image/heic,image/heif,.heic,.heif";
const WEBP = "image/webp,.webp";
const TIFF = "image/tiff,.tif,.tiff";

export const TOOLS: Tool[] = [
  // Organizar
  { id: "merge-pdf", group: "organize", accept: PDF, min: 2, max: 50, runner: "server", out: "pdf",
    endpoint: "/api/v1/general/merge-pdfs", fixed: { sortType: "orderProvided" }, fields: [] },
  { id: "split-pdf", group: "organize", accept: PDF, min: 1, max: 1, runner: "server", out: "zip",
    endpoint: "/api/v1/general/split-pages", fields: [{ name: "pageNumbers", kind: "text", default: "1", required: true }] },
  { id: "organize-pdf", group: "organize", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/general/rearrange-pages",
    fields: [
      { name: "customMode", kind: "select", choices: ["CUSTOM", "REVERSE_ORDER", "ODD_EVEN_SPLIT", "REMOVE_FIRST", "REMOVE_LAST"], default: "CUSTOM" },
      { name: "pageOrder", kind: "text", default: "", send: "pageNumbers" },
    ] },
  { id: "rotate-pdf", group: "organize", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/general/rotate-pdf", fields: [{ name: "angle", kind: "select", choices: ["90", "180", "270"], default: "90" }] },
  { id: "remove-pages", group: "organize", accept: PDF, min: 1, max: 1, runner: "pages", out: "pdf", fields: [] },
  { id: "extract-pages", group: "organize", accept: PDF, min: 1, max: 1, runner: "pages", out: "pdf",
    fields: [{ name: "extractMode", kind: "select", choices: ["single", "each"], default: "single" }] },
  { id: "workflows", group: "organize", accept: PDF, min: 1, max: 50, runner: "flow", out: "pdf", fields: [] },
  // Limpeza e divisão no navegador (pdf.js + pdf-lib): prévia, aviso de página grande e marcadores exatos
  { id: "remove-blank-pages", group: "organize", accept: PDF, min: 1, max: 1, runner: "clean", out: "pdf", fields: [] },
  { id: "remove-duplicate-pages", group: "organize", accept: PDF, min: 1, max: 1, runner: "clean", out: "pdf", fields: [] },
  { id: "split-pdf-by-size", group: "organize", accept: PDF, min: 1, max: 1, runner: "clean", out: "zip", fields: [] },
  { id: "split-pdf-by-bookmarks", group: "organize", accept: PDF, min: 1, max: 1, runner: "clean", out: "zip", fields: [] },
  { id: "compare-pdf", group: "organize", accept: PDF, min: 2, max: 2, runner: "compare", out: "txt", fields: [] },
  // Otimizar
  { id: "compress-pdf", group: "optimize", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/misc/compress-pdf", fixed: { linearize: "false", normalize: "false", grayscale: "false" }, fields: [{ name: "optimizeLevel", kind: "select", choices: ["2", "5", "8"], default: "5" }] },
  { id: "repair-pdf", group: "optimize", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/misc/repair", fields: [] },
  { id: "ocr-pdf", group: "optimize", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/misc/ocr-pdf", fixed: { ocrType: "skip-text", ocrRenderType: "hocr" },
    fields: [{ name: "languages", kind: "select", choices: ["por", "spa", "eng"], default: "por" }] },
  { id: "pdf-to-pdfa", group: "optimize", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/convert/pdf/pdfa", fields: [{ name: "outputFormat", kind: "select", choices: ["pdfa-2b", "pdfa-1"], default: "pdfa-2b" }] },
  { id: "compress-image", group: "optimize", accept: IMG, min: 1, max: 20, runner: "browser", out: "jpg",
    fields: [{ name: "quality", kind: "select", choices: ["0.8", "0.6", "0.4"], default: "0.6" }] },
  // Converter para PDF
  { id: "scan-to-pdf", group: "toPdf", accept: IMG, min: 1, max: 50, runner: "scan", out: "pdf", fields: [] },
  { id: "word-to-pdf", group: "toPdf", accept: ".doc,.docx,.odt,.rtf", min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/convert/file/pdf", fields: [] },
  { id: "powerpoint-to-pdf", group: "toPdf", accept: ".ppt,.pptx,.odp", min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/convert/file/pdf", fields: [] },
  { id: "excel-to-pdf", group: "toPdf", accept: ".xls,.xlsx,.ods,.csv", min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/convert/file/pdf", fields: [] },
  { id: "jpg-to-pdf", group: "toPdf", accept: IMG, min: 1, max: 50, runner: "server", out: "pdf",
    endpoint: "/api/v1/convert/img/pdf", fixed: { colorType: "color", autoRotate: "false" },
    fields: [{ name: "fitOption", kind: "select", choices: ["fillPage", "fitDocumentToImage", "maintainAspectRatio"], default: "maintainAspectRatio" }] },
  // XML da NF-e/NFC-e → DANFE (visualização auxiliar), gerado no navegador; vários XMLs viram um ZIP
  { id: "xml-to-danfe", group: "toPdf", accept: "text/xml,application/xml,.xml", min: 1, max: 50, runner: "danfe", out: "pdf", fields: [] },
  // Conversões de imagem no navegador (src/lib/convert): HEIC com libheif WASM (LGPL), TIFF com UTIF.js (MIT)
  { id: "dxf-to-pdf", group: "toPdf", accept: ".dxf,image/vnd.dxf,application/dxf", min: 1, max: 1, runner: "cad", out: "pdf", fields: [] },
  { id: "heic-to-pdf", group: "toPdf", accept: HEIC, min: 1, max: 50, runner: "convert", out: "pdf", fields: [] },
  { id: "webp-to-pdf", group: "toPdf", accept: WEBP, min: 1, max: 50, runner: "convert", out: "pdf", fields: [] },
  // endpoint: the app sends TIFFs to Stirling (Android can't decode TIFF); the site decodes them in the browser
  { id: "tiff-to-pdf", group: "toPdf", accept: TIFF, min: 1, max: 50, runner: "convert", out: "pdf",
    endpoint: "/api/v1/convert/img/pdf", fixed: { fitOption: "fitDocumentToImage", colorType: "color", autoRotate: "false" }, fields: [] },
  { id: "html-to-pdf", group: "toPdf", accept: ".html,.htm,.zip", min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/convert/html/pdf", fixed: { zoom: "1" }, fields: [] },
  // Conversões de documentos (lib/convert/server.ts): tipo real conferido, Stirling 3.5.0 quando há endpoint, saída validada
  { id: "epub-to-pdf", group: "toPdf", accept: ".epub,application/epub+zip", min: 1, max: 1, runner: "server", out: "pdf",
    fields: [
      { name: "includeTableOfContents", kind: "select", choices: ["true", "false"], default: "true" },
      { name: "includePageNumbers", kind: "select", choices: ["true", "false"], default: "true" },
    ] },
  // Prévia ao vivo no navegador; o PDF sai do mesmo HTML (escapado, sem scripts) pelo Stirling
  { id: "markdown-to-pdf", group: "toPdf", accept: ".md,.markdown,.txt,text/markdown,text/plain", min: 1, max: 1, runner: "mdpdf", out: "pdf",
    fields: [
      { name: "font", kind: "select", choices: ["sans", "serif", "mono"], default: "sans" },
      { name: "pageSize", kind: "select", choices: ["A4", "Letter"], default: "A4" },
    ] },
  // Só EML: não há leitor de MSG (Outlook) leve e de licença permissiva
  { id: "eml-to-pdf", group: "toPdf", accept: ".eml,.msg,message/rfc822,application/vnd.ms-outlook", min: 1, max: 1, runner: "server", out: "pdf",
    fields: [{ name: "inlineImages", kind: "select", choices: ["true", "false"], default: "true" }] },
  // No navegador (pdf-lib); a mesma rotina roda no servidor para o app
  { id: "csv-to-pdf", group: "toPdf", accept: ".csv,.tsv,.txt,text/csv,text/tab-separated-values", min: 1, max: 1, runner: "csv", out: "pdf",
    fields: [
      { name: "orientation", kind: "select", choices: ["auto", "portrait", "landscape"], default: "auto" },
      { name: "monospace", kind: "select", choices: ["false", "true"], default: "false" },
    ] },
  // Converter de PDF
  { id: "pdf-to-word", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "server", out: "docx",
    endpoint: "/api/v1/convert/pdf/word", fixed: { outputFormat: "docx" }, fields: [] },
  { id: "pdf-to-powerpoint", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "server", out: "pptx",
    endpoint: "/api/v1/convert/pdf/presentation", fixed: { outputFormat: "pptx" }, fields: [] },
  { id: "pdf-to-excel", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "server", out: "xlsx",
    endpoint: "/api/v1/convert/pdf/xlsx", fixed: { pageNumbers: "all" }, fields: [] },
  { id: "pdf-to-jpg", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "server", out: "zip",
    endpoint: "/api/v1/convert/pdf/img", fixed: { imageFormat: "jpg", singleOrMultiple: "multiple", colorType: "color" },
    fields: [{ name: "dpi", kind: "select", choices: ["72", "150", "300"], default: "150" }] },
  { id: "pdf-to-dxf", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "cad", out: "dxf", fields: [] },
  { id: "pdf-to-png", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "convert", out: "zip",
    fields: [{ name: "pageRange", kind: "text", default: "" }, { name: "dpi", kind: "select", choices: ["72", "150", "300", "600"], default: "150" }] },
  { id: "pdf-to-svg", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "convert", out: "zip",
    fields: [{ name: "pageRange", kind: "text", default: "" }] },
  { id: "extract-text", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "server", out: "txt",
    endpoint: "/api/v1/convert/pdf/text", fixed: { outputFormat: "txt" }, fields: [] },
  { id: "pdf-to-epub", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "server", out: "epub",
    fields: [{ name: "targetDevice", kind: "select", choices: ["TABLET_PHONE_IMAGES", "KINDLE_EINK_TEXT"], default: "TABLET_PHONE_IMAGES" }] },
  // Página única com as imagens embutidas; ZIP só quando o Stirling devolve recursos à parte
  { id: "pdf-to-html", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "server", out: "html", fields: [] },
  // Rota própria (/api/tools/translate-pdf): pdf.js + LibreTranslate, não Stirling
  { id: "translate-pdf", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    fields: [
      { name: "sourceLang", kind: "select", choices: ["auto", "pt", "en", "es"], default: "auto" },
      { name: "targetLang", kind: "select", choices: ["en", "pt", "es"], default: "en" },
    ] },
  { id: "pdf-to-markdown", group: "fromPdf", accept: PDF, min: 1, max: 1, runner: "markdown", out: "md", fields: [] },
  // Notas fiscais (NF-e/NFC-e) e boletos → planilha: códigos validados por DV e regras de texto, no navegador
  { id: "invoice-reader", group: "fromPdf", accept: `${PDF},${IMG}`, min: 1, max: 50, runner: "invoice", out: "xlsx", fields: [] },
  // Editar
  { id: "edit-pdf", group: "edit", accept: PDF, min: 1, max: 1, runner: "edit", out: "pdf", fields: [] },
  // Formulários: preencher e criar AcroForm no navegador (pdf-lib/pdf.js), sem enviar o arquivo
  { id: "pdf-forms", group: "edit", accept: PDF, min: 1, max: 1, runner: "forms", out: "pdf", fields: [] },
  { id: "page-numbers", group: "edit", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/misc/add-page-numbers", fixed: { customMargin: "medium", fontType: "helvetica" },
    fields: [
      { name: "position", kind: "select", choices: ["8", "2", "9", "7"], default: "8" },
      { name: "startingNumber", kind: "number", default: "1" },
      { name: "customText", kind: "text", default: "{n}" },
    ] },
  { id: "watermark", group: "edit", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/security/add-watermark", fixed: { watermarkType: "text", widthSpacer: "50", heightSpacer: "50" },
    fields: [
      { name: "watermarkText", kind: "text", default: "", required: true },
      { name: "fontSize", kind: "number", default: "30" },
      { name: "rotation", kind: "number", default: "45" },
      { name: "opacity", kind: "select", choices: ["0.2", "0.5", "0.8"], default: "0.5" },
    ] },
  { id: "crop-pdf", group: "edit", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/general/crop",
    fields: [
      { name: "x", kind: "number", default: "0" }, { name: "y", kind: "number", default: "0" },
      { name: "width", kind: "number", default: "595", required: true }, { name: "height", kind: "number", default: "842", required: true },
    ] },
  { id: "sign-pdf", group: "edit", accept: `${PDF},image/jpeg,image/png,.jpg,.jpeg,.png`, min: 1, max: 1, runner: "sign", out: "pdf",
    endpoint: "/api/v1/misc/add-image", fixed: { everyPage: "false" },
    fields: [{ name: "x", kind: "number", default: "50" }, { name: "y", kind: "number", default: "50" }] },
  { id: "resize-image", group: "edit", accept: IMG, min: 1, max: 20, runner: "browser", out: "jpg",
    fields: [{ name: "scale", kind: "select", choices: ["0.75", "0.5", "0.25"], default: "0.5" }] },
  { id: "convert-to-jpg", group: "edit", accept: IMG, min: 1, max: 20, runner: "browser", out: "jpg", fields: [] },
  { id: "heic-to-jpg", group: "edit", accept: HEIC, min: 1, max: 50, runner: "convert", out: "jpg",
    fields: [{ name: "quality", kind: "select", choices: ["0.8", "0.6", "0.4"], default: "0.8" }] },
  { id: "webp-to-png", group: "edit", accept: WEBP, min: 1, max: 50, runner: "convert", out: "png", fields: [] },
  // Segurança
  { id: "protect-pdf", group: "security", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/security/add-password", fixed: { keyLength: "256" },
    fields: [{ name: "password", kind: "password", required: true }] },
  { id: "unlock-pdf", group: "security", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/security/remove-password", fields: [{ name: "password", kind: "password", required: true }] },
  { id: "redact-pdf", group: "security", accept: PDF, min: 1, max: 1, runner: "server", out: "pdf",
    endpoint: "/api/v1/security/auto-redact", fixed: { useRegex: "false", wholeWordSearch: "false", convertPDFToImage: "true", customPadding: "0", redactColor: "#000000" },
    fields: [{ name: "listOfText", kind: "text", required: true }] },
  // Sanitizar: inventário antes/depois e conteúdo oculto no navegador; JavaScript, anexos, links e metadados pelo Stirling
  { id: "sanitize-pdf", group: "security", accept: PDF, min: 1, max: 1, runner: "sanitize", out: "pdf",
    endpoint: "/api/v1/security/sanitize-pdf", fixed: { removeFonts: "false" },
    fields: [
      { name: "removeJavaScript", kind: "select", choices: ["true", "false"], default: "true" },
      { name: "removeEmbeddedFiles", kind: "select", choices: ["true", "false"], default: "true" },
      { name: "removeLinks", kind: "select", choices: ["true", "false"], default: "true" },
      { name: "removeMetadata", kind: "select", choices: ["true", "false"], default: "true" },
      { name: "removeXMPMetadata", kind: "select", choices: ["true", "false"], default: "true" },
    ] },
];

/** Tools highlighted on the home page. */
export const FEATURED = ["scan-to-pdf"];

export const getTool = (id: string) => TOOLS.find((t) => t.id === id);

/** Does a file (name + mime) match a tool's accept list? */
export function accepts(tool: Tool, name: string, type: string): boolean {
  const ext = "." + (name.split(".").pop() ?? "").toLowerCase();
  return tool.accept.split(",").some((a) => (a.startsWith(".") ? a === ext : a === type));
}

/** Message key for a select choice (next-intl keys can't contain dots). */
export const choiceKey = (c: string) => c.replace(/\./g, "_");
