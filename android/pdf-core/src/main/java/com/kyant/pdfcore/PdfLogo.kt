package com.kyant.pdfcore

import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.graphics.image.LosslessFactory

/** Only for newly generated documents. Keep the source alpha and QR contrast. */
object PdfLogo {
    private val bitmap by lazy {
        requireNotNull(PdfLogo::class.java.getResourceAsStream("/ilyp-logo.png")).use {
            requireNotNull(BitmapFactory.decodeStream(it))
        }
    }

    data class Placement(val left: Float, val bottom: Float, val width: Float, val height: Float) {
        val top get() = bottom + height
        val right get() = left + width
        val footer get() = top + bottom / 2
    }

    fun layout(w: Float, h: Float): Placement {
        val margin = 0.03f * minOf(w, h)
        val aspect = 2100f / 396f
        val height = minOf(h * 0.03f, w * 0.30f / aspect, 30f)
        val width = height * aspect
        return Placement(w - margin - width, margin, width, height)
    }

    /** Draw before the renderer, then constrain its canvas to the remaining space. */
    fun startPage(doc: PdfDocument, info: PdfDocument.PageInfo): PdfDocument.Page {
        val page = doc.startPage(info)
        val w = info.pageWidth.toFloat()
        val h = info.pageHeight.toFloat()
        val box = layout(w, h)
        val scale = (h - box.footer) / h
        with(page.canvas) {
            drawBitmap(bitmap, null, RectF(box.left, h - box.top, box.right, h - box.bottom), Paint(Paint.FILTER_BITMAP_FLAG))
            translate(w * (1 - scale) / 2, 0f)
            scale(scale, scale)
            clipRect(0f, 0f, w, h)
        }
        return page
    }

    /** For new pages with an already reserved footer. */
    fun draw(doc: PDDocument, extendSheet: Boolean = false) {
        val image = LosslessFactory.createFromImage(doc, bitmap)
        for (page in doc.pages) {
            val box = layout(page.mediaBox.width, page.mediaBox.height)
            val offset = if (extendSheet) box.footer else 0f
            if (extendSheet) {
                if (page.mediaBox.height + offset > 14400f) continue
                page.mediaBox = com.tom_roush.pdfbox.pdmodel.common.PDRectangle(
                    0f, -offset, page.mediaBox.width, page.mediaBox.height + offset,
                )
            }
            PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use {
                it.drawImage(image, box.left, box.bottom - offset, box.width, box.height)
            }
        }
    }
}
