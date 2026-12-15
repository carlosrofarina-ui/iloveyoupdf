package com.iloveyoupdf.app.reader.annotations

import com.tom_roush.pdfbox.cos.COSArray
import com.tom_roush.pdfbox.cos.COSFloat
import com.tom_roush.pdfbox.cos.COSName
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.graphics.color.PDColor
import com.tom_roush.pdfbox.pdmodel.graphics.color.PDDeviceRGB
import com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationMarkup
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationTextMarkup
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAppearanceDictionary
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAppearanceStream
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDBorderStyleDictionary

/** Kind of a text markup annotation (PDF 32000 §12.5.6.10). */
enum class TextMarkupKind(val subtype: String) {
    Highlight(PDAnnotationTextMarkup.SUB_TYPE_HIGHLIGHT),
    Underline(PDAnnotationTextMarkup.SUB_TYPE_UNDERLINE),
    StrikeOut(PDAnnotationTextMarkup.SUB_TYPE_STRIKEOUT)
}

/** A point in PDF user space (origin bottom-left). */
data class PdfPoint(val x: Float, val y: Float)

/**
 * Writes the reader's marks as *standard* PDF annotations (Highlight / Underline / StrikeOut / Ink)
 * instead of flattening them into the page content, so other readers (Acrobat, Chrome, Preview,
 * Okular…) list them, let the user edit or delete them, and render them through the appearance
 * stream written here. Pure PdfBox, offline.
 */
object PdfStandardAnnotations {

    /** Normalised (0..1, top-left origin) → PDF user space for a page of [pageW]×[pageH]. */
    fun toPdf(nx: Float, ny: Float, pageW: Float, pageH: Float, originX: Float = 0f, originY: Float = 0f) =
        PdfPoint(originX + nx * pageW, originY + (1f - ny) * pageH)

    /**
     * QuadPoints for one rectangle, in the order every viewer actually honours
     * (upper-left, upper-right, lower-left, lower-right), see PDFBOX-3809.
     */
    fun quadPoints(left: Float, bottom: Float, right: Float, top: Float): FloatArray =
        floatArrayOf(left, top, right, top, left, bottom, right, bottom)

    /** Adds a Highlight / Underline / StrikeOut annotation over [rect] (PDF user space). */
    fun addTextMarkup(
        doc: PDDocument,
        page: PDPage,
        kind: TextMarkupKind,
        rect: PDRectangle,
        colorArgb: Int,
        contents: String? = null
    ): PDAnnotationTextMarkup {
        val a = PDAnnotationTextMarkup(kind.subtype)
        a.rectangle = rect
        a.quadPoints = quadPoints(rect.lowerLeftX, rect.lowerLeftY, rect.upperRightX, rect.upperRightY)
        a.color = pdColor(colorArgb)
        if (kind == TextMarkupKind.Highlight) a.constantOpacity = 0.4f
        contents?.let { a.contents = it }
        a.isPrinted = true
        a.appearance = appearance(doc, rect) { cs ->
            val (r, g, b) = rgb(colorArgb)
            val h = rect.height
            when (kind) {
                TextMarkupKind.Highlight -> {
                    alpha(doc, cs, fill = 0.4f, multiply = true)
                    cs.setNonStrokingColor(r, g, b)
                    cs.addRect(0f, 0f, rect.width, h)
                    cs.fill()
                }
                TextMarkupKind.Underline, TextMarkupKind.StrikeOut -> {
                    val lw = (h * 0.07f).coerceIn(0.6f, 3f)
                    val y = if (kind == TextMarkupKind.Underline) lw else h * 0.45f
                    cs.setStrokingColor(r, g, b)
                    cs.setLineWidth(lw)
                    cs.moveTo(0f, y); cs.lineTo(rect.width, y)
                    cs.stroke()
                }
            }
        }
        page.annotations.add(a)
        return a
    }

    /** Adds an Ink (freehand) annotation. [paths] are in PDF user space; [width] in points. */
    fun addInk(
        doc: PDDocument,
        page: PDPage,
        paths: List<List<PdfPoint>>,
        colorArgb: Int,
        width: Float,
        opacity: Float = 1f
    ): PDAnnotationMarkup? {
        val usable = paths.filter { it.size >= 2 }
        if (usable.isEmpty()) return null
        val all = usable.flatten()
        val pad = width / 2f + 1f
        val rect = PDRectangle(
            all.minOf { it.x } - pad, all.minOf { it.y } - pad,
            (all.maxOf { it.x } - all.minOf { it.x }) + 2 * pad,
            (all.maxOf { it.y } - all.minOf { it.y }) + 2 * pad
        )
        val a = PDAnnotationMarkup()
        a.cosObject.setName(COSName.SUBTYPE, SUB_TYPE_INK)
        a.rectangle = rect
        a.color = pdColor(colorArgb)
        if (opacity < 1f) a.constantOpacity = opacity
        a.isPrinted = true
        val inkList = COSArray()
        usable.forEach { path ->
            val arr = COSArray()
            path.forEach { p -> arr.add(COSFloat(p.x)); arr.add(COSFloat(p.y)) }
            inkList.add(arr)
        }
        a.cosObject.setItem(COSName.getPDFName("InkList"), inkList)
        val bs = PDBorderStyleDictionary(); bs.width = width
        a.cosObject.setItem(COSName.BS, bs)
        a.appearance = appearance(doc, rect) { cs ->
            val (r, g, b) = rgb(colorArgb)
            if (opacity < 1f) alpha(doc, cs, stroke = opacity)
            cs.setStrokingColor(r, g, b)
            cs.setLineWidth(width)
            cs.setLineCapStyle(1); cs.setLineJoinStyle(1)
            usable.forEach { path ->
                path.forEachIndexed { i, p ->
                    val x = p.x - rect.lowerLeftX; val y = p.y - rect.lowerLeftY
                    if (i == 0) cs.moveTo(x, y) else cs.lineTo(x, y)
                }
            }
            cs.stroke()
        }
        page.annotations.add(a)
        return a
    }

    const val SUB_TYPE_INK = "Ink"

    // ── internals ──────────────────────────────────────────────────────────

    private fun appearance(doc: PDDocument, rect: PDRectangle, draw: (PDPageContentStream) -> Unit): PDAppearanceDictionary {
        val stream = PDAppearanceStream(doc)
        stream.bBox = PDRectangle(rect.width, rect.height)
        stream.resources = com.tom_roush.pdfbox.pdmodel.PDResources()
        // The BBox starts at 0,0: a Matrix maps it onto the annotation rectangle automatically
        // (PDF 32000 §12.5.5 algorithm 8.1), so drawing in local coordinates is enough.
        PDPageContentStream(doc, stream).use(draw)
        val dict = PDAppearanceDictionary()
        dict.setNormalAppearance(stream)
        return dict
    }

    private fun alpha(doc: PDDocument, cs: PDPageContentStream, fill: Float? = null, stroke: Float? = null, multiply: Boolean = false) {
        val gs = PDExtendedGraphicsState()
        fill?.let { gs.nonStrokingAlphaConstant = it }
        stroke?.let { gs.strokingAlphaConstant = it }
        if (multiply) gs.cosObject.setName(COSName.BM, "Multiply")
        cs.setGraphicsStateParameters(gs)
    }

    private fun rgb(argb: Int) = Triple(
        ((argb shr 16) and 0xFF) / 255f,
        ((argb shr 8) and 0xFF) / 255f,
        (argb and 0xFF) / 255f
    )

    private fun pdColor(argb: Int): PDColor {
        val (r, g, b) = rgb(argb)
        return PDColor(floatArrayOf(r, g, b), PDDeviceRGB.INSTANCE)
    }
}
