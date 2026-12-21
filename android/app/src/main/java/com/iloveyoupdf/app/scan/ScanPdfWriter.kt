package com.iloveyoupdf.app.scan

import android.content.Context
import android.graphics.Bitmap
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory
import com.tom_roush.pdfbox.pdmodel.graphics.state.RenderingMode
import com.tom_roush.pdfbox.util.Matrix
import com.kyant.pdfcore.searchable.InvisibleWord
import java.io.OutputStream

/**
 * Writes page images to a PDF, one image per page, each with the iloveyoupdf.org watermark
 * (full transparent logo, bottom-right, ~3% of the page height) per [WatermarkLayout].
 */
class ScanPdfWriter(private val context: Context) {

    /**
     * [words], when given, holds the OCR words of each page (normalized to that page's bitmap);
     * they're written over the image as invisible text (render mode 3), so the PDF is searchable
     * and its text can be selected and copied in any reader.
     */
    fun write(
        pages: List<Bitmap>, format: PageFormat, quality: ImageQuality, out: OutputStream,
        words: List<List<InvisibleWord>>? = null,
    ) {
        writeLazy(pages.map { b -> { b } }, format, quality, out, words?.let { w -> { i, _ -> w.getOrNull(i).orEmpty() } })
    }

    /**
     * One page at a time: each bitmap is made, recognized ([ocr]), written into the PDF and
     * dropped before the next one, so a 30-page scan of 50 MP photos never holds every page in
     * memory at once. Returns the recognized words of each page (empty without [ocr]).
     */
    fun writeLazy(
        pages: List<() -> Bitmap>, format: PageFormat, quality: ImageQuality, out: OutputStream,
        ocr: ((Int, Bitmap) -> List<InvisibleWord>)? = null,
    ): List<List<InvisibleWord>> {
        val allWords = mutableListOf<List<InvisibleWord>>()
        PDFBoxResourceLoader.init(context.applicationContext)
        PDDocument().use { doc ->
            for ((index, make) in pages.withIndex()) {
                val bitmap = make()
                val size = format.pageSize(bitmap.width, bitmap.height)
                val page = PDPage(PDRectangle(size.width, size.height))
                doc.addPage(page)
                val layout = WatermarkLayout.compute(size)
                val words = ocr?.let { f -> runCatching { f(index, bitmap) }.getOrElse { emptyList() } }.orEmpty()
                allWords += words
                val flat = opaque(bitmap)
                val image = JPEGFactory.createFromImage(doc, flat, quality.jpeg)
                // only our own white-flattened copy is freed: the page bitmap may be the on-screen preview
                if (flat !== bitmap) flat.recycle()
                PDPageContentStream(doc, page).use { cs ->
                    val r = WatermarkLayout.fit(image.width, image.height, layout.content)
                    cs.drawImage(image, r.left, r.bottom, r.width, r.height)
                    if (words.isNotEmpty()) drawInvisibleText(cs, words, r)
                }
            }
            com.kyant.pdfcore.PdfLogo.draw(doc)
            doc.save(out)
        }
        return allWords
    }

    private fun drawInvisibleText(cs: PDPageContentStream, words: List<InvisibleWord>, r: Box) {
        val font = PDType1Font.HELVETICA
        for (word in words) {
            val text = OcrText.latin1(word.text)
            if (text.isBlank()) continue
            val wPt = ((word.right - word.left) * r.width).coerceAtLeast(0.01f)
            val hPt = ((word.bottom - word.top) * r.height).coerceAtLeast(0.01f)
            val size = hPt.coerceIn(2f, 400f)
            val raw = runCatching { font.getStringWidth(text) / 1000f * size }.getOrNull() ?: continue
            val scaleX = if (raw > 0.01f) (wPt / raw).coerceIn(0.05f, 20f) else 1f
            val x = r.left + word.left * r.width
            val y = r.top - word.bottom * r.height
            cs.beginText()
            cs.setRenderingMode(RenderingMode.NEITHER)
            cs.setFont(font, size)
            cs.setTextMatrix(Matrix(scaleX, 0f, 0f, 1f, x, y))
            cs.showText(text)
            cs.endText()
        }
    }

    /** JPEG has no alpha: flatten onto white. */
    private fun opaque(src: Bitmap): Bitmap {
        if (!src.hasAlpha()) return src
        val out = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        android.graphics.Canvas(out).apply { drawColor(android.graphics.Color.WHITE); drawBitmap(src, 0f, 0f, null) }
        return out
    }
}
