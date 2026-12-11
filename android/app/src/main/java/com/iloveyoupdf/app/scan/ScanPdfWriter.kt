package com.iloveyoupdf.app.scan

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.chethan616.clearpdf.R
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory
import com.tom_roush.pdfbox.pdmodel.graphics.image.LosslessFactory
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject
import com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState
import java.io.OutputStream

/**
 * Writes page images to a PDF, one image per page, each with the iloveyoupdf.org watermark
 * (brand symbol + text, bottom-right, 60% opacity, ~3% of the page height) per [WatermarkLayout].
 */
class ScanPdfWriter(private val context: Context) {

    fun write(pages: List<Bitmap>, format: PageFormat, quality: ImageQuality, out: OutputStream) {
        PDFBoxResourceLoader.init(context.applicationContext)
        PDDocument().use { doc ->
            val symbolBmp = BitmapFactory.decodeResource(context.resources, R.drawable.ilyp_watermark_symbol)
            val symbol = LosslessFactory.createFromImage(doc, symbolBmp)
            val font = PDType1Font.HELVETICA_BOLD
            val alpha = PDExtendedGraphicsState().apply {
                nonStrokingAlphaConstant = WatermarkLayout.OPACITY
                strokingAlphaConstant = WatermarkLayout.OPACITY
            }
            for (bitmap in pages) {
                val size = format.pageSize(bitmap.width, bitmap.height)
                val page = PDPage(PDRectangle(size.width, size.height))
                doc.addPage(page)
                val layout = WatermarkLayout.compute(size)
                val image = JPEGFactory.createFromImage(doc, opaque(bitmap), quality.jpeg)
                PDPageContentStream(doc, page).use { cs ->
                    val r = WatermarkLayout.fit(bitmap.width, bitmap.height, layout.content)
                    cs.drawImage(image, r.left, r.bottom, r.width, r.height)
                    drawWatermark(cs, layout, symbol, font, alpha)
                }
            }
            doc.save(out)
        }
    }

    private fun drawWatermark(
        cs: PDPageContentStream, l: WatermarkLayout, symbol: PDImageXObject, font: PDType1Font, alpha: PDExtendedGraphicsState,
    ) {
        cs.saveGraphicsState()
        cs.setGraphicsStateParameters(alpha)
        cs.drawImage(symbol, l.symbol.left, l.symbol.bottom, l.symbol.width, l.symbol.height)
        cs.beginText()
        cs.setFont(font, l.fontSize)
        cs.setNonStrokingColor(0x1B / 255f, 0x25 / 255f, 0x39 / 255f) // brand navy
        cs.newLineAtOffset(l.text.left, l.baseline)
        cs.showText(WatermarkLayout.TEXT)
        cs.endText()
        cs.restoreGraphicsState()
    }

    /** JPEG has no alpha: flatten onto white. */
    private fun opaque(src: Bitmap): Bitmap {
        if (!src.hasAlpha()) return src
        val out = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        android.graphics.Canvas(out).apply { drawColor(android.graphics.Color.WHITE); drawBitmap(src, 0f, 0f, null) }
        return out
    }
}
