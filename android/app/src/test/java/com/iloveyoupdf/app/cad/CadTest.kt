package com.iloveyoupdf.app.cad

import androidx.test.core.app.ApplicationProvider
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CadTest {
    @Test fun roundTrip() {
        PDFBoxResourceLoader.init(ApplicationProvider.getApplicationContext())
        val drawing = PDDocument().use { doc ->
            val page = PDPage()
            doc.addPage(page)
            PDPageContentStream(doc, page).use {
                it.moveTo(20f, 10f)
                it.lineTo(92f, 46f)
                it.stroke()
            }
            parseDxf(extractDxf(page))
        }
        val pdf = plot(drawing, PlotOptions(paper = "fit", scale = 1), setOf("C_000000"))
        PDDocument.load(pdf).use {
            val line = parseDxf(extractDxf(it.getPage(0))).shapes.single().points
            assertEquals(25.4, line[1].x - line[0].x, 0.05)
            assertEquals(12.7, line[1].y - line[0].y, 0.05)
        }
    }

    @Test fun asciiOnly() {
        assertEquals("binary", runCatching { parseDxf("AutoCAD Binary DXF") }.exceptionOrNull()?.message)
        val d = parseDxf("0 SECTION 2 ENTITIES 0 ARC 8 A 40 5 50 0 51 90 0 SOLID 0 ENDSEC 0 EOF".replace(' ', '\n'))
        assertEquals(setOf("SOLID"), d.ignored)
        assertEquals("A", d.shapes.single().layer)
        assertEquals(5.0, d.shapes.single().points.last().y, 0.001)
    }
}
