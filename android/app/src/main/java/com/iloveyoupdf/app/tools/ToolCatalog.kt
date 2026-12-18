package com.iloveyoupdf.app.tools

/**
 * The app's tool list. Mirrors web/src/lib/tools.ts (same ids, groups, fields and limits) so the
 * app and the site stay in step; [local] tools run on the device (ClearPDF screens), the rest
 * upload to `POST {base}/api/tools/{id}`.
 */
enum class ToolGroup(val id: String) { ORGANIZE("organize"), OPTIMIZE("optimize"), TO_PDF("toPdf"), FROM_PDF("fromPdf"), EDIT("edit"), SECURITY("security") }

sealed interface Field {
    val name: String
    data class Select(override val name: String, val choices: List<String>, val default: String) : Field
    data class Input(
        override val name: String,
        val kind: Kind,
        val default: String = "",
        val required: Boolean = false,
    ) : Field
    enum class Kind { TEXT, PASSWORD, NUMBER }
}

/** Where a tool runs: on the device (a route of the app) or on the server. */
sealed interface Runner {
    /** A ClearPDF screen, by its navigation route. */
    data class Local(val route: String) : Runner
    /** Upload to the API. */
    data object Server : Runner
    /** Server tool that also sends a drawn signature as `imageFile`. */
    data object Sign : Runner
    /** Extract text of two PDFs on the server, then diff on the device. */
    data object Compare : Runner
}

data class Tool(
    val id: String,
    val group: ToolGroup,
    /** MIME types for the system file picker. */
    val mimes: List<String>,
    /** Accepted extensions (lower case, no dot), to validate picked files. */
    val extensions: List<String>,
    val min: Int,
    val max: Int,
    val runner: Runner,
    val fields: List<Field> = emptyList(),
    /** Extension of the result when the server sends no file name. */
    val out: String = "pdf",
) {
    val isLocal: Boolean get() = runner is Runner.Local
    val usesServer: Boolean get() = !isLocal

    fun accepts(fileName: String): Boolean =
        fileName.substringAfterLast('.', "").lowercase() in extensions
}

object ToolCatalog {
    private val PDF_MIME = listOf("application/pdf")
    private val PDF_EXT = listOf("pdf")
    private val IMG_MIME = listOf("image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp")
    private val IMG_EXT = listOf("jpg", "jpeg", "png", "webp", "gif", "bmp")
    private val HEIC_MIME = listOf("image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence")
    private val HEIC_EXT = listOf("heic", "heif")
    private val WEBP_MIME = listOf("image/webp")
    private val TIFF_MIME = listOf("image/tiff")
    private val WORD_MIME = listOf(
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.oasis.opendocument.text", "application/rtf", "text/rtf",
    )
    private val PPT_MIME = listOf(
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/vnd.oasis.opendocument.presentation",
    )
    private val XLS_MIME = listOf(
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.oasis.opendocument.spreadsheet", "text/csv", "text/comma-separated-values",
    )

    /** Routes of the ClearPDF screens used by local tools (see DocsNavGraph). */
    object Routes {
        const val MERGE = "merge_pdf"
        const val SPLIT = "split_pdf"
        const val COMPRESS = "compress_pdf"
        const val ENCRYPT = "encrypt_pdf"
        const val DECRYPT = "decrypt_pdf"
        const val IMAGES_TO_PDF = "images_to_pdf"
        const val IMAGE_TOOLS = "image_tools"
        const val SCAN = "scan_document"
        const val SIGN = "sign_pdf_visual"
        const val VIEWER = "pdf_viewer"
        const val ORGANIZE = "organize_pdf"
        const val EXTRACT_PAGES = "extract_pages"
        const val EXTRACT_TEXT = "extract_text"
        /** Picks a PDF and opens it in the reader, whose toolbar is the editor. */
        const val EDIT = "edit_pdf"
        /** Fill / create AcroForm fields (com.iloveyoupdf.app.ui.forms). */
        const val FORMS = "pdf_forms"
        /** Invoices (NF-e/NFC-e) and boletos → spreadsheet (com.iloveyoupdf.app.ui.invoice). */
        const val INVOICE = "invoice_reader"
        /** NF-e/NFC-e XML → DANFE PDF (com.iloveyoupdf.app.ui.danfe). */
        const val DANFE = "xml_to_danfe"
        /** Saved tool sequences (DocsNavGraph ROUTE_FLOWS). */
        const val FLOWS = "flows"
        /** Image conversions on the device (com.iloveyoupdf.app.ui.convert), one route per tool. */
        const val CONVERT_PREFIX = "convert/"
        fun convert(id: String) = CONVERT_PREFIX + id
        /** Blank/duplicate removal and split by size/bookmarks (com.iloveyoupdf.app.ui.clean), one route per tool. */
        const val CLEAN_BLANK = "clean_blank"
        const val CLEAN_DUPLICATES = "clean_duplicates"
        const val CLEAN_SIZE = "clean_size"
        const val CLEAN_BOOKMARKS = "clean_bookmarks"
        /** Route → tool id, for the shared CleanScreen. */
        val CLEAN = mapOf(CLEAN_BLANK to "remove-blank-pages", CLEAN_DUPLICATES to "remove-duplicate-pages", CLEAN_SIZE to "split-pdf-by-size", CLEAN_BOOKMARKS to "split-pdf-by-bookmarks")
    }

    private fun pdf(id: String, group: ToolGroup, runner: Runner = Runner.Server, out: String = "pdf", min: Int = 1, max: Int = 1, fields: List<Field> = emptyList()) =
        Tool(id, group, PDF_MIME, PDF_EXT, min, max, runner, fields, out)

    val tools: List<Tool> = listOf(
        // Organizar
        pdf("merge-pdf", ToolGroup.ORGANIZE, Runner.Local(Routes.MERGE), min = 2, max = 50),
        pdf("split-pdf", ToolGroup.ORGANIZE, Runner.Local(Routes.SPLIT), out = "zip"),
        pdf("organize-pdf", ToolGroup.ORGANIZE, fields = listOf(
            Field.Select("customMode", listOf("CUSTOM", "REVERSE_ORDER", "ODD_EVEN_SPLIT", "REMOVE_FIRST", "REMOVE_LAST"), "CUSTOM"),
            Field.Input("pageOrder", Field.Kind.TEXT),
        )),
        pdf("rotate-pdf", ToolGroup.ORGANIZE, fields = listOf(Field.Select("angle", listOf("90", "180", "270"), "90"))),
        // on the site these run in the browser; here, the on-device ClearPDF screens
        pdf("remove-pages", ToolGroup.ORGANIZE, Runner.Local(Routes.ORGANIZE)),
        pdf("extract-pages", ToolGroup.ORGANIZE, Runner.Local(Routes.EXTRACT_PAGES), fields = listOf(Field.Select("extractMode", listOf("single", "each"), "single"))),
        pdf("workflows", ToolGroup.ORGANIZE, Runner.Local(Routes.FLOWS), max = 50),
        // on the device like the site does in the browser: preview, oversized-page warning, exact bookmarks
        pdf("remove-blank-pages", ToolGroup.ORGANIZE, Runner.Local(Routes.CLEAN_BLANK)),
        pdf("remove-duplicate-pages", ToolGroup.ORGANIZE, Runner.Local(Routes.CLEAN_DUPLICATES)),
        pdf("split-pdf-by-size", ToolGroup.ORGANIZE, Runner.Local(Routes.CLEAN_SIZE), out = "zip"),
        pdf("split-pdf-by-bookmarks", ToolGroup.ORGANIZE, Runner.Local(Routes.CLEAN_BOOKMARKS), out = "zip"),
        pdf("compare-pdf", ToolGroup.ORGANIZE, Runner.Compare, out = "txt", min = 2, max = 2),
        // Otimizar
        pdf("compress-pdf", ToolGroup.OPTIMIZE, Runner.Local(Routes.COMPRESS)),
        pdf("repair-pdf", ToolGroup.OPTIMIZE),
        // All 17 languages the server has (OcrLanguages); the site still lists por/spa/eng.
        pdf("ocr-pdf", ToolGroup.OPTIMIZE, fields = listOf(Field.Select("languages", OcrLanguages.CODES, OcrLanguages.DEFAULT))),
        pdf("pdf-to-pdfa", ToolGroup.OPTIMIZE, fields = listOf(Field.Select("outputFormat", listOf("pdfa-2b", "pdfa-1"), "pdfa-2b"))),
        Tool("compress-image", ToolGroup.OPTIMIZE, IMG_MIME, IMG_EXT, 1, 20, Runner.Local(Routes.IMAGE_TOOLS), out = "jpg"),
        // Converter para PDF
        Tool("word-to-pdf", ToolGroup.TO_PDF, WORD_MIME, listOf("doc", "docx", "odt", "rtf"), 1, 1, Runner.Server),
        Tool("powerpoint-to-pdf", ToolGroup.TO_PDF, PPT_MIME, listOf("ppt", "pptx", "odp"), 1, 1, Runner.Server),
        Tool("excel-to-pdf", ToolGroup.TO_PDF, XLS_MIME, listOf("xls", "xlsx", "ods", "csv"), 1, 1, Runner.Server),
        Tool("scan-to-pdf", ToolGroup.TO_PDF, IMG_MIME, IMG_EXT, 1, 50, Runner.Local(Routes.SCAN)),
        Tool("jpg-to-pdf", ToolGroup.TO_PDF, IMG_MIME, IMG_EXT, 1, 50, Runner.Local(Routes.IMAGES_TO_PDF)),
        // NF-e/NFC-e XML → DANFE preview, drawn on the device with PdfBox (the site does it in the browser)
        Tool("xml-to-danfe", ToolGroup.TO_PDF, listOf("text/xml", "application/xml"), listOf("xml"), 1, 50, Runner.Local(Routes.DANFE)),
        // HEIC with ImageDecoder (Android 9+), WebP with BitmapFactory, both on the device; TIFF goes to the
        // server (Stirling img→pdf), since Android has no TIFF decoder. The site does all three in the browser.
        Tool("dxf-to-pdf", ToolGroup.TO_PDF, listOf("*/*"), listOf("dxf"), 1, 1, Runner.Local(Routes.convert("dxf-to-pdf"))),
        Tool("heic-to-pdf", ToolGroup.TO_PDF, HEIC_MIME, HEIC_EXT, 1, 50, Runner.Local(Routes.convert("heic-to-pdf"))),
        Tool("webp-to-pdf", ToolGroup.TO_PDF, WEBP_MIME, listOf("webp"), 1, 50, Runner.Local(Routes.convert("webp-to-pdf"))),
        Tool("tiff-to-pdf", ToolGroup.TO_PDF, TIFF_MIME, listOf("tif", "tiff"), 1, 50, Runner.Server),
        Tool("html-to-pdf", ToolGroup.TO_PDF, listOf("text/html", "application/zip"), listOf("html", "htm", "zip"), 1, 1, Runner.Server),
        Tool("epub-to-pdf", ToolGroup.TO_PDF, listOf("application/epub+zip"), listOf("epub"), 1, 1, Runner.Server, listOf(
            Field.Select("includeTableOfContents", listOf("true", "false"), "true"),
            Field.Select("includePageNumbers", listOf("true", "false"), "true"),
        )),
        Tool("markdown-to-pdf", ToolGroup.TO_PDF, listOf("text/markdown", "text/plain"), listOf("md", "markdown", "txt"), 1, 1, Runner.Server, listOf(
            Field.Select("font", listOf("sans", "serif", "mono"), "sans"),
            Field.Select("pageSize", listOf("A4", "Letter"), "A4"),
        )),
        Tool("eml-to-pdf", ToolGroup.TO_PDF, listOf("message/rfc822", "application/vnd.ms-outlook"), listOf("eml", "msg"), 1, 1, Runner.Server,
            listOf(Field.Select("inlineImages", listOf("true", "false"), "true"))),
        Tool("csv-to-pdf", ToolGroup.TO_PDF, listOf("text/csv", "text/tab-separated-values", "text/plain", "application/vnd.ms-excel"), listOf("csv", "tsv", "txt"), 1, 1, Runner.Server, listOf(
            Field.Select("orientation", listOf("auto", "portrait", "landscape"), "auto"),
            Field.Select("monospace", listOf("false", "true"), "false"),
        )),
        // Converter de PDF
        pdf("pdf-to-epub", ToolGroup.FROM_PDF, out = "epub", fields = listOf(
            Field.Select("targetDevice", listOf("TABLET_PHONE_IMAGES", "KINDLE_EINK_TEXT"), "TABLET_PHONE_IMAGES"),
        )),
        pdf("pdf-to-html", ToolGroup.FROM_PDF, out = "html"),
        pdf("pdf-to-word", ToolGroup.FROM_PDF, out = "docx"),
        pdf("pdf-to-powerpoint", ToolGroup.FROM_PDF, out = "pptx"),
        pdf("pdf-to-excel", ToolGroup.FROM_PDF, out = "xlsx"),
        pdf("pdf-to-jpg", ToolGroup.FROM_PDF, out = "zip", fields = listOf(Field.Select("dpi", listOf("72", "150", "300"), "150"))),
        // rendered with PdfRenderer on the device; SVG text from PdfBox
        pdf("pdf-to-dxf", ToolGroup.FROM_PDF, Runner.Local(Routes.convert("pdf-to-dxf")), out = "dxf"),
        pdf("pdf-to-png", ToolGroup.FROM_PDF, Runner.Local(Routes.convert("pdf-to-png")), out = "zip", fields = listOf(
            Field.Input("pageRange", Field.Kind.TEXT),
            Field.Select("dpi", listOf("72", "150", "300", "600"), "150"),
        )),
        pdf("pdf-to-svg", ToolGroup.FROM_PDF, Runner.Local(Routes.convert("pdf-to-svg")), out = "zip", fields = listOf(Field.Input("pageRange", Field.Kind.TEXT))),
        pdf("extract-text", ToolGroup.FROM_PDF, out = "txt"),
        pdf("pdf-to-markdown", ToolGroup.FROM_PDF, Runner.Local(Routes.EXTRACT_TEXT), out = "md"),
        // codes checked by their DVs + fixed text rules, on the device (PdfBox, ML Kit), like the site in the browser
        Tool("invoice-reader", ToolGroup.FROM_PDF, PDF_MIME + IMG_MIME, PDF_EXT + IMG_EXT, 1, 50, Runner.Local(Routes.INVOICE), out = "xlsx"),
        // the site's own route (pdf.js + LibreTranslate), not Stirling
        pdf("translate-pdf", ToolGroup.FROM_PDF, fields = listOf(
            Field.Select("sourceLang", listOf("auto", "pt", "en", "es"), "auto"),
            Field.Select("targetLang", listOf("en", "pt", "es"), "en"),
        )),
        // Editar
        // the site edits in the browser; here, the app's reader/editor (text, images, shapes, pen, forms)
        pdf("edit-pdf", ToolGroup.EDIT, Runner.Local(Routes.EDIT)),
        // forms are filled/created on the device with PdfBox, like the site does in the browser
        pdf("pdf-forms", ToolGroup.EDIT, Runner.Local(Routes.FORMS)),
        pdf("page-numbers", ToolGroup.EDIT, fields = listOf(
            Field.Select("position", listOf("8", "2", "9", "7"), "8"),
            Field.Input("startingNumber", Field.Kind.NUMBER, "1"),
            Field.Input("customText", Field.Kind.TEXT, "{n}"),
        )),
        pdf("watermark", ToolGroup.EDIT, fields = listOf(
            Field.Input("watermarkText", Field.Kind.TEXT, required = true),
            Field.Input("fontSize", Field.Kind.NUMBER, "30"),
            Field.Input("rotation", Field.Kind.NUMBER, "45"),
            Field.Select("opacity", listOf("0.2", "0.5", "0.8"), "0.5"),
        )),
        pdf("crop-pdf", ToolGroup.EDIT, fields = listOf(
            Field.Input("x", Field.Kind.NUMBER, "0"), Field.Input("y", Field.Kind.NUMBER, "0"),
            Field.Input("width", Field.Kind.NUMBER, "595", required = true),
            Field.Input("height", Field.Kind.NUMBER, "842", required = true),
        )),
        // Visual signing on the device (drag + resize); the site's x/y fields stay for reference.
        pdf("sign-pdf", ToolGroup.EDIT, Runner.Local(Routes.SIGN), fields = listOf(
            Field.Input("x", Field.Kind.NUMBER, "50"), Field.Input("y", Field.Kind.NUMBER, "50"),
        )),
        Tool("resize-image", ToolGroup.EDIT, IMG_MIME, IMG_EXT, 1, 20, Runner.Local(Routes.IMAGE_TOOLS), out = "jpg"),
        Tool("convert-to-jpg", ToolGroup.EDIT, IMG_MIME, IMG_EXT, 1, 20, Runner.Local(Routes.IMAGE_TOOLS), out = "jpg"),
        Tool("heic-to-jpg", ToolGroup.EDIT, HEIC_MIME, HEIC_EXT, 1, 50, Runner.Local(Routes.convert("heic-to-jpg")), out = "jpg",
            fields = listOf(Field.Select("quality", listOf("0.8", "0.6", "0.4"), "0.8"))),
        Tool("webp-to-png", ToolGroup.EDIT, WEBP_MIME, listOf("webp"), 1, 50, Runner.Local(Routes.convert("webp-to-png")), out = "png"),
        // Segurança
        pdf("protect-pdf", ToolGroup.SECURITY, Runner.Local(Routes.ENCRYPT)),
        pdf("unlock-pdf", ToolGroup.SECURITY, Runner.Local(Routes.DECRYPT)),
        pdf("redact-pdf", ToolGroup.SECURITY, fields = listOf(Field.Input("listOfText", Field.Kind.TEXT, required = true))),
        // Stirling sanitize + the site's finishing pass (leftover attachments, orphans), checked to open before it is sent
        pdf("sanitize-pdf", ToolGroup.SECURITY, fields = listOf("removeJavaScript", "removeEmbeddedFiles", "removeLinks", "removeMetadata", "removeXMPMetadata")
            .map { Field.Select(it, listOf("true", "false"), "true") }),
    )

    fun byId(id: String): Tool? = tools.firstOrNull { it.id == id }

    fun inGroup(group: ToolGroup): List<Tool> = tools.filter { it.group == group }

    /** Message key for a select choice (same rule as the site: dots become underscores). */
    fun choiceKey(choice: String): String = choice.replace('.', '_')

    /**
     * Search by the (localized) name/description the caller resolves, accent- and case-insensitive.
     * Every word of the query must match.
     */
    fun search(query: String, text: (Tool) -> String): List<Tool> {
        val words = normalize(query).split(' ').filter { it.isNotBlank() }
        if (words.isEmpty()) return tools
        return tools.filter { t ->
            val hay = normalize(text(t) + " " + t.id.replace('-', ' '))
            words.all { it in hay }
        }
    }

    fun normalize(s: String): String =
        java.text.Normalizer.normalize(s.lowercase(), java.text.Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "")
}
