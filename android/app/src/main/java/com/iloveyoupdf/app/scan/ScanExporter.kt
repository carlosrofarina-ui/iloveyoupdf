package com.iloveyoupdf.app.scan

import android.content.Context
import android.graphics.Bitmap
import com.kyant.pdfcore.searchable.InvisibleWord
import java.io.File
import java.util.Date

/**
 * Builds the output PDFs: one with every page, or one per image (named -01, -02, …).
 *
 * [mode] reshapes the pages first: Livro splits each photo at the spine into two pages; Identidade
 * puts front and back (two photos) on one sheet. [ocr], when given, recognizes each final page and
 * its words go in as an invisible text layer (searchable PDF); the recognized text is also written
 * next to each PDF as `<name>.txt`, which the local history indexes for search.
 */
class ScanExporter(private val context: Context, private val outDir: File) {

    fun export(
        pages: List<() -> Bitmap>,
        settings: ExportSettings,
        now: Date = Date(),
        mode: ScanMode = ScanMode.DOCUMENT,
        ocr: ((Bitmap) -> List<InvisibleWord>)? = null,
    ): List<File> {
        outDir.mkdirs()
        val writer = ScanPdfWriter(context)
        val arranged = arrange(pages, mode, settings.bookRightToLeft)
        fun writeFile(file: File, group: List<() -> Bitmap>) {
            // page by page (never every bitmap at once); OCR failing (no ML Kit model yet,
            // Play services missing) only leaves that page without the text layer
            val recognize = ocr?.takeIf { settings.ocr }
            val words = try {
                file.outputStream().use { out ->
                    writer.writeLazy(group, settings.format, settings.quality, out, recognize?.let { f -> { _, bmp -> f(bmp) } })
                }
            } catch (e: Throwable) {
                file.delete()
                throw e
            }
            val text = words.takeIf { recognize != null }?.joinToString("\n\n") { OcrText.plainText(it) }?.trim()
            if (!text.isNullOrEmpty()) File(file.parentFile, file.nameWithoutExtension + ".txt").writeText(text)
        }
        return when (settings.mode) {
            OutputMode.SINGLE_PDF -> listOf(File(outDir, ScanNaming.pdf(now)).also { writeFile(it, arranged) })
            OutputMode.PDF_PER_IMAGE -> arranged.mapIndexed { i, page ->
                File(outDir, ScanNaming.pdf(now, i + 1)).also { writeFile(it, listOf(page)) }
            }
        }
    }

    companion object {
        /** The pages that go in the PDF for [mode]; still lazy, so only one full image is in memory at a time. */
        fun arrange(pages: List<() -> Bitmap>, mode: ScanMode, rightToLeft: Boolean = false): List<() -> Bitmap> = when (mode) {
            ScanMode.BOOK -> pages.flatMap { page ->
                val halves by lazy { ScanImageProcessor.splitBook(page()) }
                BookPages.ordered(listOf({ halves[0] }, { halves.getOrElse(1) { halves[0] } }), rightToLeft)
            }
            ScanMode.ID_CARD -> IdCardLayout.pairs(pages).map { pair -> { ScanImageProcessor.idCardSheet(pair.map { it() }) } }
            else -> pages
        }
    }
}
