package com.iloveyoupdf.app.cad

import android.graphics.Path
import android.graphics.PointF
import com.tom_roush.pdfbox.contentstream.PDFGraphicsStreamEngine
import com.tom_roush.pdfbox.cos.COSName
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDFont
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImage
import com.tom_roush.pdfbox.util.Matrix
import com.tom_roush.pdfbox.util.Vector
import java.io.ByteArrayOutputStream
import java.util.Locale
import kotlin.math.*

private const val MM = 72.0 / 25.4
internal data class PlotOptions(
    val paper: String = "A4", val landscape: Boolean = false,
    val scale: Int = 0, val width: Double = 0.25,
)

internal fun plot(d: Drawing, o: PlotOptions, layers: Set<String>): ByteArray {
    val shapes = d.shapes.filter { it.layer in layers }
    require(shapes.isNotEmpty())
    val left = shapes.minOf { s -> s.points.minOf { it.x } }
    val bottom = shapes.minOf { s -> s.points.minOf { it.y } }
    val w = shapes.maxOf { s -> s.points.maxOf { it.x } + (s.text?.length ?: 0)*s.height*0.7 } - left
    val h = shapes.maxOf { s -> s.points.maxOf { it.y } + if (s.text != null) s.height else 0.0 } - bottom
    val paper = when (o.paper) {
        "A1" -> 594.0 to 841.0
        "A2" -> 420.0 to 594.0
        "A3" -> 297.0 to 420.0
        "fit" -> w/max(1,o.scale)+10 to h/max(1,o.scale)+10
        else -> 210.0 to 297.0
    }
    val (pw, ph) = if (o.landscape && o.paper != "fit") paper.second to paper.first else paper
    val scale = when {
        o.scale > 0 -> 1.0/o.scale
        o.paper == "fit" -> 1.0
        else -> min((pw-10)/w.coerceAtLeast(0.001), (ph-10)/h.coerceAtLeast(0.001))
    }
    require(max(pw, ph)*MM <= 14400 && w*scale <= pw-9.99 && h*scale <= ph-9.99) { "limit" }
    fun x(p: Pt) = (((p.x-left)*scale + (pw-w*scale)/2)*MM).toFloat()
    fun y(p: Pt) = (((p.y-bottom)*scale + (ph-h*scale)/2)*MM).toFloat()
    val bytes = ByteArrayOutputStream()
    PDDocument().use { doc ->
        val page = PDPage(PDRectangle((pw*MM).toFloat(), (ph*MM).toFloat()))
        doc.addPage(page)
        PDPageContentStream(doc, page).use { cs ->
            cs.setLineWidth((o.width*MM).toFloat())
            for (s in shapes) {
                val r = (s.color shr 16 and 255)/255f
                val g = (s.color shr 8 and 255)/255f
                val b = (s.color and 255)/255f
                cs.setStrokingColor(r,g,b)
                cs.setNonStrokingColor(r,g,b)
                val start = s.points.first()
                if (s.text != null) {
                    val size = (s.height.takeIf { it > 0 } ?: 2.0)*scale*MM
                    cs.beginText()
                    cs.setFont(PDType1Font.HELVETICA, size.toFloat())
                    cs.setTextMatrix(Matrix.getRotateInstance(s.angle, x(start), y(start)))
                    for (line in s.text.lines()) {
                        cs.showText(line.map { if (it.code in 32..126 || it.code in 161..255) it else '?' }.joinToString(""))
                        cs.newLineAtOffset(0f, (-size*1.2).toFloat())
                    }
                    cs.endText()
                } else {
                    val dash = when {
                        "CENTER" in s.dash || "DASHDOT" in s.dash -> floatArrayOf(10f,3f,2f,3f)
                        "DASH" in s.dash || "HIDDEN" in s.dash -> floatArrayOf(6f,3f)
                        "DOT" in s.dash -> floatArrayOf(1f,2f)
                        else -> floatArrayOf()
                    }
                    cs.setLineDashPattern(dash, 0f)
                    cs.moveTo(x(start), y(start))
                    for (i in 1 until s.points.size) cs.lineTo(x(s.points[i]), y(s.points[i]))
                    if (s.fill) cs.fill() else cs.stroke()
                }
            }
        }
        com.kyant.pdfcore.PdfLogo.draw(doc, extendSheet = true)
        doc.save(bytes)
    }
    return bytes.toByteArray().also { data -> com.kyant.pdfcore.io.PdfLoad.load(data).use { require(it.numberOfPages == 1) } }
}

/** PdfBox has already applied the CTM. Rotate around the crop box, keeping Y pointing up. */
internal fun extractDxf(page: PDPage): String {
    val box = page.cropBox
    val factor = page.userUnit / MM
    fun project(p: PointF): Pt {
        val u = (p.x - box.lowerLeftX)*factor
        val v = (p.y - box.lowerLeftY)*factor
        return when (page.rotation) {
            90 -> Pt(v,box.width*factor-u)
            180 -> Pt(box.width*factor-u,box.height*factor-v)
            270 -> Pt(box.height*factor-v,u)
            else -> Pt(u,v)
        }
    }
    val entities = StringBuilder()
    val layers = linkedMapOf<Int,String>()
    var count = 0
    fun emit(type: String, rgb: Int, data: String) {
        require(++count <= 45000) { "limit" }
        val layer = layers.getOrPut(rgb) { String.format(Locale.ROOT, "C_%06X", rgb) }
        entities.append("0\n$type\n5\n${(count+255).toString(16)}\n100\nAcDbEntity\n8\n$layer\n420\n$rgb\n100\n")
            .append(if (type == "LINE") "AcDbLine" else "AcDbText").append('\n').append(data)
    }
    fun fmt(x: Double) = String.format(Locale.ROOT, "%.5f", x)
    fun pos(p: Pt) = "10\n${fmt(p.x)}\n20\n${fmt(p.y)}\n"
    val engine = object : PDFGraphicsStreamEngine(page) {
        var first = PointF()
        var cursor = PointF()
        val segments = mutableListOf<Pair<PointF, PointF>>()
        override fun moveTo(x: Float, y: Float) { cursor = PointF(x,y); first = cursor }
        override fun lineTo(x: Float, y: Float) {
            require(segments.size < 45000) { "limit" }
            val end = PointF(x,y)
            if (cursor.x != x || cursor.y != y) segments.add(cursor to end)
            cursor = end
        }
        override fun curveTo(x1: Float,y1: Float,x2: Float,y2: Float,x3: Float,y3: Float) {
            val p = cursor
            for (i in 1..32) {
                val t = i/32f
                val u = 1-t
                fun value(a: Float,b: Float,c: Float,d: Float) = u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d
                lineTo(value(p.x,x1,x2,x3), value(p.y,y1,y2,y3))
            }
        }
        override fun appendRectangle(a: PointF,b: PointF,c: PointF,d: PointF) {
            moveTo(a.x,a.y); lineTo(b.x,b.y); lineTo(c.x,c.y); lineTo(d.x,d.y); closePath()
        }
        override fun getCurrentPoint() = cursor
        override fun closePath() = lineTo(first.x,first.y)
        override fun endPath() = segments.clear()
        fun paint(color: Int) {
            for ((p,q) in segments) {
                val b = project(q)
                emit("LINE",color,pos(project(p))+"11\n${fmt(b.x)}\n21\n${fmt(b.y)}\n")
            }
            endPath()
        }
        override fun strokePath() = paint(graphicsState.strokingColor.toRGB())
        override fun fillPath(windingRule: Path.FillType) = paint(graphicsState.nonStrokingColor.toRGB())
        override fun fillAndStrokePath(windingRule: Path.FillType) = strokePath()
        override fun showGlyph(m: Matrix,font: PDFont,code: Int,displacement: Vector) {
            val text = font.toUnicode(code)?.takeIf { it.isNotBlank() } ?: return
            val escaped = text.map { if (it.code in 32..126) it.toString() else "\\U+" + it.code.toString(16).padStart(4,'0') }.joinToString("")
            val p = project(PointF(m.translateX,m.translateY))
            val height = hypot(m.shearX,m.scaleY)*factor
            val angle = Math.toDegrees(atan2(m.shearY.toDouble(),m.scaleX.toDouble())) - page.rotation
            emit("TEXT", graphicsState.nonStrokingColor.toRGB(), pos(p)+"40\n${fmt(height)}\n50\n${fmt(angle)}\n1\n$escaped\n100\nAcDbText\n")
        }
        override fun clip(windingRule: Path.FillType) {}
        override fun drawImage(pdImage: PDImage) {}
        override fun shadingFill(shadingName: COSName) {}
    }
    engine.processPage(page)
    require(count > 0) { "scan" }
    return buildString {
        append("0\nSECTION\n2\nHEADER\n9\n\$ACADVER\n1\nAC1015\n9\n\$INSUNITS\n70\n4\n0\nENDSEC\n")
        append("0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n5\n2\n100\nAcDbSymbolTable\n70\n${layers.size}\n")
        var handle = count + 256
        for ((rgb,name) in layers) append("0\nLAYER\n5\n${(++handle).toString(16)}\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n2\n$name\n70\n0\n62\n${nearestAci(rgb)}\n420\n$rgb\n6\nCONTINUOUS\n")
        append("0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n")
        append(entities)
        append("0\nENDSEC\n0\nEOF\n")
    }.also { require(parseDxf(it).shapes.isNotEmpty()) }
}
