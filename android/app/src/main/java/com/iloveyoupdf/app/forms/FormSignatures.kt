package com.iloveyoupdf.app.forms

import android.graphics.Bitmap
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.graphics.image.LosslessFactory
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDSignatureField
import java.io.File
import java.io.OutputStream

/**
 * A saved signature (from the vault) drawn into a form's signature box: in "Preencher" on the
 * existing signature fields, in "Criar formulário" on the signature fields just placed. The image
 * goes in the page content, aspect kept and centred in the box (a visual signature, like "Assinar
 * PDF"; not a cryptographic one).
 */
object FormSignatures {

    /** Where [img] (w × h) goes inside [box]: fitted, centred. Returns (x, y, w, h) in points. */
    fun fit(box: PDRectangle, imgW: Int, imgH: Int): FloatArray {
        if (imgW <= 0 || imgH <= 0) return floatArrayOf(box.lowerLeftX, box.lowerLeftY, 0f, 0f)
        val s = minOf(box.width / imgW, box.height / imgH)
        val w = imgW * s; val h = imgH * s
        return floatArrayOf(box.lowerLeftX + (box.width - w) / 2, box.lowerLeftY + (box.height - h) / 2, w, h)
    }

    private fun draw(doc: PDDocument, page: PDPage, rect: PDRectangle, bitmap: Bitmap, cache: MutableMap<Bitmap, PDImageXObject>) {
        val img = cache.getOrPut(bitmap) { LosslessFactory.createFromImage(doc, bitmap) }
        val (x, y, w, h) = fit(rect, bitmap.width, bitmap.height).let { listOf(it[0], it[1], it[2], it[3]) }
        PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { cs ->
            cs.drawImage(img, x, y, w, h)
        }
    }

    /** Fill: [byField] maps a signature field's full name to the image drawn in each of its boxes. */
    fun stampFields(doc: PDDocument, byField: Map<String, Bitmap>): Int {
        if (byField.isEmpty()) return 0
        val form = doc.documentCatalog.acroForm ?: return 0
        val cache = HashMap<Bitmap, PDImageXObject>()
        var n = 0
        for (field in form.fieldTree) {
            if (field !is PDSignatureField) continue
            val bmp = byField[field.fullyQualifiedName] ?: continue
            for (w in field.widgets) {
                val page = w.page ?: doc.pages.firstOrNull { p -> p.annotations.any { it.cosObject === w.cosObject } } ?: continue
                val rect = w.rectangle ?: continue
                draw(doc, page, rect, bmp, cache); n++
            }
        }
        return n
    }

    /** Create: [byFieldId] maps a new signature field's id to its image. */
    fun stampNew(doc: PDDocument, fields: List<NewField>, byFieldId: Map<Long, Bitmap>): Int {
        val cache = HashMap<Bitmap, PDImageXObject>()
        var n = 0
        for (nf in fields) {
            if (nf.kind != FormKind.SIGNATURE || nf.page !in 0 until doc.numberOfPages) continue
            val bmp = byFieldId[nf.id] ?: continue
            val page = doc.getPage(nf.page)
            draw(doc, page, PdfForms.toPdfRect(nf.box, page.cropBox ?: page.mediaBox, page.rotation), bmp, cache); n++
        }
        return n
    }

    /** [PdfForms.fill] plus the chosen signatures (drawn before a flatten). */
    fun fill(src: File, values: Map<String, String>, flatten: Boolean, signatures: Map<String, Bitmap>, out: OutputStream) {
        com.kyant.pdfcore.io.PdfLoad.load(src).use { doc ->
            stampFields(doc, signatures)
            PdfForms.fill(doc, values, flatten)
            doc.save(out)
        }
    }

    /** [PdfForms.create] plus the chosen signatures on the new signature fields. */
    fun create(src: File, fields: List<NewField>, signatures: Map<Long, Bitmap>, out: OutputStream) {
        com.kyant.pdfcore.io.PdfLoad.load(src).use { doc ->
            PdfForms.create(doc, fields)
            stampNew(doc, fields, signatures)
            doc.save(out)
        }
    }
}
