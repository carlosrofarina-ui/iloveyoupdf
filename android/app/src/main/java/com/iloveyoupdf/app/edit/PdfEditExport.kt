package com.iloveyoupdf.app.edit

import android.content.Context
import android.net.Uri
import com.chethan616.clearpdf.ui.viewmodel.ExportOverlay
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * "Editar PDF": writes the viewer's edits into a real PDF. Order per page: form values (AcroForm,
 * appearances regenerated) → in-place text edits → text, images, shapes, drawing, highlight (as
 * vector content above the page) → sticky notes (real annotations). Moved out of
 * PdfViewerViewModel so it can be tested on its own.
 */
object PdfEditExport {

    /** Writes [source] with every overlay applied to [outputUri]. Blocking: call off the main thread. */
    fun export(
        context: Context,
        source: Uri,
        overlaysByPage: Map<Int, List<ExportOverlay>>,
        outputUri: Uri
    ) {
        com.kyant.pdfcore.internal.PdfBox.ensureInitialized(context)
        val inputStream = context.contentResolver.openInputStream(source)
            ?: throw IllegalStateException("Cannot open source PDF")

        com.tom_roush.pdfbox.pdmodel.PDDocument.load(inputStream).use { pdDoc ->
            // Form values first: the fields regenerate their own appearances in the form's fonts,
            // and any markup is then drawn above them.
            val formValues = overlaysByPage.values.flatten().filterIsInstance<ExportOverlay.FormValue>()
                .associate { it.fieldName to it.value }
            if (formValues.isNotEmpty()) runCatching { com.kyant.pdfcore.form.PdfFormWidgets.apply(pdDoc, formValues) }
            overlaysByPage.forEach { (pageIdx, overlays) ->
                if (pageIdx !in 0 until pdDoc.numberOfPages) return@forEach
                val page = pdDoc.getPage(pageIdx)
                val pageW = (page.cropBox ?: page.mediaBox)?.width ?: return@forEach
                val pageH = (page.cropBox ?: page.mediaBox)?.height ?: return@forEach

                // Real text edits first: they rewrite the page's own content stream, and every
                // other overlay is then drawn above the edited text.
                val textEdits = overlays.filterIsInstance<ExportOverlay.TextReplace>().map { it.toPdfTextEdit() }
                if (textEdits.isNotEmpty()) {
                    runCatching { com.kyant.pdfcore.text.PdfTextEditor.applyEdits(pdDoc, pageIdx, textEdits) }
                }

                com.tom_roush.pdfbox.pdmodel.PDPageContentStream(
                    pdDoc, page,
                    com.tom_roush.pdfbox.pdmodel.PDPageContentStream.AppendMode.APPEND,
                    true, true
                ).use { cs ->
                    for (overlay in overlays) {
                        drawOverlayOnPage(cs, overlay, pageW, pageH, pdDoc, page)
                    }
                }
            }

            val outputStream = context.contentResolver.openOutputStream(outputUri)
                ?: throw IllegalStateException("Cannot open output stream")
            outputStream.use { pdDoc.save(it) }
        }
    }

    private fun drawOverlayOnPage(
        cs: com.tom_roush.pdfbox.pdmodel.PDPageContentStream,
        overlay: ExportOverlay,
        pageW: Float,
        pageH: Float,
        pdDoc: com.tom_roush.pdfbox.pdmodel.PDDocument,
        page: com.tom_roush.pdfbox.pdmodel.PDPage
    ) {
        fun nx(x: Float) = x * pageW
        fun ny(y: Float) = (1f - y) * pageH  // PDF Y=0 is bottom

        try {
            when (overlay) {
                is ExportOverlay.Stroke -> {
                    if (overlay.points.size < 2) return
                    val c = Rgb(overlay.colorArgb)
                    cs.saveGraphicsState()
                    val gs = com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState()
                    gs.strokingAlphaConstant = overlay.alpha
                    cs.setGraphicsStateParameters(gs)
                    cs.setStrokingColor(c.red(), c.green(), c.blue())
                    cs.setLineWidth((overlay.widthNorm * min(pageW, pageH)).coerceAtLeast(0.5f))
                    cs.setLineCapStyle(1)
                    cs.setLineJoinStyle(1)
                    overlay.points.forEachIndexed { idx, pt ->
                        if (idx == 0) cs.moveTo(nx(pt.x), ny(pt.y))
                        else cs.lineTo(nx(pt.x), ny(pt.y))
                    }
                    cs.stroke()
                    cs.restoreGraphicsState()
                }

                is ExportOverlay.RectShape -> {
                    val c = Rgb(overlay.colorArgb)
                    val x1 = nx(minOf(overlay.start.x, overlay.end.x))
                    val y1 = ny(maxOf(overlay.start.y, overlay.end.y))
                    val w = abs(nx(overlay.end.x) - nx(overlay.start.x))
                    val h = abs(ny(overlay.start.y) - ny(overlay.end.y))
                    cs.saveGraphicsState()
                    val gs = com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState()
                    gs.strokingAlphaConstant = overlay.alpha
                    gs.nonStrokingAlphaConstant = overlay.alpha
                    cs.setGraphicsStateParameters(gs)
                    if (overlay.filled) {
                        cs.setNonStrokingColor(c.red(), c.green(), c.blue())
                        cs.addRect(x1, y1, w, h)
                        cs.fill()
                    } else {
                        cs.setStrokingColor(c.red(), c.green(), c.blue())
                        cs.setLineWidth(1.5f)
                        cs.addRect(x1, y1, w, h)
                        cs.stroke()
                    }
                    cs.restoreGraphicsState()
                }

                is ExportOverlay.OvalShape -> {
                    val c = Rgb(overlay.colorArgb)
                    val cx = nx((overlay.start.x + overlay.end.x) / 2f)
                    val cy = ny((overlay.start.y + overlay.end.y) / 2f)
                    val rx = abs(nx(overlay.end.x) - nx(overlay.start.x)) / 2f
                    val ry = abs(ny(overlay.start.y) - ny(overlay.end.y)) / 2f
                    cs.saveGraphicsState()
                    val gs = com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState()
                    gs.strokingAlphaConstant = overlay.alpha
                    gs.nonStrokingAlphaConstant = overlay.alpha
                    cs.setGraphicsStateParameters(gs)
                    // Approximate ellipse with Bezier curves
                    val k = 0.5523f
                    if (overlay.filled) {
                        cs.setNonStrokingColor(c.red(), c.green(), c.blue())
                        cs.moveTo(cx - rx, cy)
                        cs.curveTo(cx - rx, cy + ry * k, cx - rx * k, cy + ry, cx, cy + ry)
                        cs.curveTo(cx + rx * k, cy + ry, cx + rx, cy + ry * k, cx + rx, cy)
                        cs.curveTo(cx + rx, cy - ry * k, cx + rx * k, cy - ry, cx, cy - ry)
                        cs.curveTo(cx - rx * k, cy - ry, cx - rx, cy - ry * k, cx - rx, cy)
                        cs.fill()
                    } else {
                        cs.setStrokingColor(c.red(), c.green(), c.blue())
                        cs.setLineWidth(1.5f)
                        cs.moveTo(cx - rx, cy)
                        cs.curveTo(cx - rx, cy + ry * k, cx - rx * k, cy + ry, cx, cy + ry)
                        cs.curveTo(cx + rx * k, cy + ry, cx + rx, cy + ry * k, cx + rx, cy)
                        cs.curveTo(cx + rx, cy - ry * k, cx + rx * k, cy - ry, cx, cy - ry)
                        cs.curveTo(cx - rx * k, cy - ry, cx - rx, cy - ry * k, cx - rx, cy)
                        cs.stroke()
                    }
                    cs.restoreGraphicsState()
                }

                is ExportOverlay.LineShape -> {
                    val c = Rgb(overlay.colorArgb)
                    val x1 = nx(overlay.start.x); val y1 = ny(overlay.start.y)
                    val x2 = nx(overlay.end.x);   val y2 = ny(overlay.end.y)
                    cs.saveGraphicsState()
                    val gs = com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState()
                    gs.strokingAlphaConstant = overlay.alpha
                    cs.setGraphicsStateParameters(gs)
                    cs.setStrokingColor(c.red(), c.green(), c.blue())
                    cs.setLineWidth((overlay.widthNorm * min(pageW, pageH)).coerceAtLeast(0.5f))
                    cs.setLineCapStyle(1)
                    cs.moveTo(x1, y1)
                    cs.lineTo(x2, y2)
                    if (overlay.arrowHead) {
                        val angle = atan2((y2 - y1).toDouble(), (x2 - x1).toDouble())
                        val headLen = (overlay.widthNorm * min(pageW, pageH) * 4f).coerceAtLeast(8f).toDouble()
                        val a1 = angle + PI - PI / 6
                        val a2 = angle + PI + PI / 6
                        cs.moveTo(x2, y2)
                        cs.lineTo((x2 + headLen * cos(a1)).toFloat(), (y2 + headLen * sin(a1)).toFloat())
                        cs.moveTo(x2, y2)
                        cs.lineTo((x2 + headLen * cos(a2)).toFloat(), (y2 + headLen * sin(a2)).toFloat())
                    }
                    cs.stroke()
                    cs.restoreGraphicsState()
                }

                is ExportOverlay.ImageStamp -> {
                    if (overlay.bitmap.isRecycled) return
                    val pdImage = runCatching {
                        com.tom_roush.pdfbox.pdmodel.graphics.image.LosslessFactory
                            .createFromImage(pdDoc, overlay.bitmap)
                    }.getOrElse { return }
                    val x = nx(minOf(overlay.start.x, overlay.end.x))
                    val y = ny(maxOf(overlay.start.y, overlay.end.y))
                    val w = abs(nx(overlay.end.x) - nx(overlay.start.x))
                    val h = abs(ny(overlay.start.y) - ny(overlay.end.y))
                    cs.saveGraphicsState()
                    cs.drawImage(pdImage, x, y, w, h)
                    cs.restoreGraphicsState()
                }

                is ExportOverlay.TextStamp -> {
                    if (overlay.text.isBlank()) return
                    val c = Rgb(overlay.colorArgb)
                    val font = com.tom_roush.pdfbox.pdmodel.font.PDType1Font.HELVETICA
                    val size = (overlay.fontSizeNorm * pageH).coerceIn(4f, pageH)
                    val leading = size * 1.2f
                    // PDFBox's WinAnsi encoding rejects unsupported glyphs; sanitize to Latin-1.
                    val lines = overlay.text.split("\n").map { line ->
                        buildString { line.forEach { ch -> append(if (ch.code in 32..255) ch else '?') } }
                    }
                    val startX = nx(overlay.position.x)
                    val startY = ny(overlay.position.y) - size  // baseline for first line
                    cs.beginText()
                    cs.setNonStrokingColor(c.red(), c.green(), c.blue())
                    cs.setFont(font, size)
                    cs.newLineAtOffset(startX, startY)
                    lines.forEachIndexed { idx, line ->
                        if (idx > 0) cs.newLineAtOffset(0f, -leading)
                        runCatching { cs.showText(line) }
                    }
                    cs.endText()
                }

                is ExportOverlay.Ink -> {
                    val box = page.cropBox ?: page.mediaBox
                    val ox = box?.lowerLeftX ?: 0f
                    val oy = box?.lowerLeftY ?: 0f
                    com.iloveyoupdf.app.reader.annotations.PdfStandardAnnotations.addInk(
                        pdDoc, page,
                        listOf(overlay.points.map {
                            com.iloveyoupdf.app.reader.annotations.PdfStandardAnnotations.toPdf(it.x, it.y, pageW, pageH, ox, oy)
                        }),
                        overlay.colorArgb,
                        (overlay.widthNorm * pageW).coerceAtLeast(0.5f),
                        overlay.alpha
                    )
                }

                is ExportOverlay.TextMarkup -> {
                    val box = page.cropBox ?: page.mediaBox
                    val ox = box?.lowerLeftX ?: 0f
                    val oy = box?.lowerLeftY ?: 0f
                    val l = ox + overlay.left * pageW
                    val r = ox + overlay.right * pageW
                    val t = oy + (1f - overlay.top) * pageH
                    val b = oy + (1f - overlay.bottom) * pageH
                    com.iloveyoupdf.app.reader.annotations.PdfStandardAnnotations.addTextMarkup(
                        pdDoc, page, overlay.kind,
                        com.tom_roush.pdfbox.pdmodel.common.PDRectangle(minOf(l, r), minOf(t, b), abs(r - l), abs(t - b)),
                        overlay.colorArgb
                    )
                }

                // Already applied to the content stream / form before this pass.
                is ExportOverlay.TextReplace -> Unit
                is ExportOverlay.FormValue -> Unit

                is ExportOverlay.NoteStamp -> {
                    // A real, clickable PDF sticky-note annotation.
                    val c = Rgb(overlay.colorArgb)
                    val note = com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationText()
                    note.setContents(overlay.text)
                    note.name = com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationText.NAME_NOTE
                    note.color = com.tom_roush.pdfbox.pdmodel.graphics.color.PDColor(
                        floatArrayOf(c.red(), c.green(), c.blue()),
                        com.tom_roush.pdfbox.pdmodel.graphics.color.PDDeviceRGB.INSTANCE
                    )
                    val ax = nx(overlay.position.x)
                    val ay = ny(overlay.position.y)
                    val iconSize = (min(pageW, pageH) * 0.03f).coerceIn(14f, 28f)
                    note.rectangle = com.tom_roush.pdfbox.pdmodel.common.PDRectangle(ax, ay - iconSize, iconSize, iconSize)
                    page.annotations.add(note)
                }
            }
        } catch (_: Exception) {
            // Silently skip overlay that fails to render
        }
    }
}

/** Colour channels 0..1 of an ARGB int (Color.valueOf needs API 26; minSdk is 23). */
private class Rgb(private val argb: Int) {
    fun red() = ((argb shr 16) and 0xFF) / 255f
    fun green() = ((argb shr 8) and 0xFF) / 255f
    fun blue() = (argb and 0xFF) / 255f
}
