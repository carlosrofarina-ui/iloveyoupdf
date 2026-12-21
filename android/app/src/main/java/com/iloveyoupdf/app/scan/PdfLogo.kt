package com.iloveyoupdf.app.scan

import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.graphics.image.LosslessFactory

/** Only for newly generated documents. Keep the source alpha and QR contrast. */
object PdfLogo {
    val bitmap by lazy {
        requireNotNull(PdfLogo::class.java.getResourceAsStream("/ilyp-logo.png")).use {
            requireNotNull(BitmapFactory.decodeStream(it))
        }
    }

    /** Draw before the renderer, then constrain its canvas to the remaining space. */
    fun startPage(doc: PdfDocument, info: PdfDocument.PageInfo): PdfDocument.Page {
        val page = doc.startPage(info)
        val w = info.pageWidth.toFloat()
        val h = info.pageHeight.toFloat()
        val box = WatermarkLayout.compute(PageSize(w, h)).logo
        val scale = (h - box.top - box.bottom / 2) / h
        with(page.canvas) {
            drawBitmap(bitmap, null, RectF(box.left, h - box.top, box.right, h - box.bottom), Paint(Paint.FILTER_BITMAP_FLAG))
            translate(w * (1 - scale) / 2, 0f)
            scale(scale, scale)
            clipRect(0f, 0f, w, h)
        }
        return page
    }

    /** For new pages with an already reserved footer. */
    fun draw(doc: PDDocument) {
        val image = LosslessFactory.createFromImage(doc, bitmap)
        for (page in doc.pages) {
            val box = WatermarkLayout.compute(PageSize(page.mediaBox.width, page.mediaBox.height)).logo
            PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use {
                it.drawImage(image, box.left, box.bottom, box.width, box.height)
            }
        }
    }
}
