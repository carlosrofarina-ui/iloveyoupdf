package com.iloveyoupdf.app.sign

import android.content.Context
import android.graphics.Bitmap
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory
import com.tom_roush.pdfbox.pdmodel.graphics.image.LosslessFactory
import com.tom_roush.pdfbox.util.Matrix
import java.io.File
import java.io.InputStream
import java.io.OutputStream

/** One signature placed on one page (0-based), in shown-page normalized coordinates. */
data class Placement(val page: Int, val signature: Bitmap, val box: NormRect)

/** Stamps signature images onto a PDF, on the device, at the exact boxes the user chose. */
class PdfSigner(private val context: Context) {

    fun pageBoxes(pdf: File): List<PdfPageBox> {
        PDFBoxResourceLoader.init(context.applicationContext)
        return com.kyant.pdfcore.io.PdfLoad.load(pdf).use { doc -> doc.pages.map { it.box() } }
    }

    fun sign(pdf: File, placements: List<Placement>, out: OutputStream) {
        PDFBoxResourceLoader.init(context.applicationContext)
        com.kyant.pdfcore.io.PdfLoad.load(pdf).use { doc ->
            val images = HashMap<Bitmap, com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject>()
            for ((index, group) in placements.groupBy { it.page }) {
                val page = doc.getPage(index)
                val box = page.box()
                PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { cs ->
                    for (p in group) {
                        val image = images.getOrPut(p.signature) { LosslessFactory.createFromImage(doc, p.signature) }
                        val m = SignGeometry.imageMatrix(SignGeometry.toPdf(p.box, box), box.rotation)
                        cs.saveGraphicsState()
                        cs.transform(Matrix(m[0], m[1], m[2], m[3], m[4], m[5]))
                        cs.drawImage(image, 0f, 0f, 1f, 1f)
                        cs.restoreGraphicsState()
                    }
                }
            }
            doc.save(out)
        }
    }

    private fun PDPage.box(): PdfPageBox {
        val c = cropBox
        return PdfPageBox(c.lowerLeftX, c.lowerLeftY, c.width, c.height, rotation)
    }

    companion object {
        /** An image as input: a one-page PDF the size of the picture (72 dpi, long side ≤ 842 pt). */
        fun imageToPdf(context: Context, image: Bitmap, out: File) {
            PDFBoxResourceLoader.init(context.applicationContext)
            val scale = minOf(1f, 842f / maxOf(image.width, image.height))
            val w = image.width * scale
            val h = image.height * scale
            PDDocument().use { doc ->
                val page = PDPage(PDRectangle(w, h))
                doc.addPage(page)
                val img = JPEGFactory.createFromImage(doc, image, 0.9f)
                PDPageContentStream(doc, page).use { it.drawImage(img, 0f, 0f, w, h) }
                doc.save(out)
            }
        }

        fun copy(input: InputStream, out: File) = out.outputStream().use { input.copyTo(it) }
    }
}
