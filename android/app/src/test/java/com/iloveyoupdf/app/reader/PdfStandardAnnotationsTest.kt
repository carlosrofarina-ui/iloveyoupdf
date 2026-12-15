package com.iloveyoupdf.app.reader

import android.content.Context
import android.graphics.Color
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import com.chethan616.clearpdf.ui.viewmodel.ExportOverlay
import com.chethan616.clearpdf.ui.viewmodel.NormalizedPoint
import com.iloveyoupdf.app.edit.PdfEditExport
import com.iloveyoupdf.app.reader.annotations.PdfStandardAnnotations
import com.iloveyoupdf.app.reader.annotations.TextMarkupKind
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.cos.COSArray
import com.tom_roush.pdfbox.cos.COSName
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationTextMarkup
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageFitDestination
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PdfStandardAnnotationsTest {
    private val context get() = ApplicationProvider.getApplicationContext<Context>()

    @Before fun init() = PDFBoxResourceLoader.init(context)

    private fun blank(pages: Int = 1): File {
        val f = File.createTempFile("src", ".pdf")
        PDDocument().use { d -> repeat(pages) { d.addPage(PDPage(PDRectangle.A4)) }; d.save(f) }
        return f
    }

    @Test fun quadPointsUseViewerOrder() {
        assertArrayEquals(floatArrayOf(1f, 4f, 3f, 4f, 1f, 2f, 3f, 2f), PdfStandardAnnotations.quadPoints(1f, 2f, 3f, 4f), 0f)
    }

    @Test fun toPdfFlipsY() {
        val p = PdfStandardAnnotations.toPdf(0.25f, 0.25f, 400f, 800f)
        assertEquals(100f, p.x, 0.001f)
        assertEquals(600f, p.y, 0.001f)
    }

    @Test fun exportWritesStandardAnnotationsThatSurviveReload() {
        val src = blank()
        val out = File.createTempFile("out", ".pdf")
        val pts = listOf(NormalizedPoint(0.1f, 0.1f), NormalizedPoint(0.3f, 0.2f), NormalizedPoint(0.5f, 0.15f))
        PdfEditExport.export(
            context, Uri.fromFile(src),
            mapOf(0 to listOf(
                ExportOverlay.Ink(pts, Color.BLUE, 0.004f, 1f),
                ExportOverlay.TextMarkup(TextMarkupKind.Highlight, 0.1f, 0.30f, 0.6f, 0.33f, Color.YELLOW),
                ExportOverlay.TextMarkup(TextMarkupKind.Underline, 0.1f, 0.40f, 0.6f, 0.43f, Color.RED),
                ExportOverlay.TextMarkup(TextMarkupKind.StrikeOut, 0.1f, 0.50f, 0.6f, 0.53f, Color.RED)
            )),
            Uri.fromFile(out)
        )
        PDDocument.load(out).use { doc ->
            val annots = doc.getPage(0).annotations
            assertEquals(listOf("Ink", "Highlight", "Underline", "StrikeOut"), annots.map { it.subtype })
            annots.forEach { assertNotNull("${it.subtype} needs an appearance", it.appearance?.normalAppearance) }

            val ink = annots[0]
            val inkList = ink.cosObject.getDictionaryObject(COSName.getPDFName("InkList")) as COSArray
            assertEquals(1, inkList.size())
            assertEquals(6, (inkList.getObject(0) as COSArray).size())
            // y of 0.1 from the top of an A4 page
            val r = ink.rectangle
            assertTrue(r.upperRightY > PDRectangle.A4.height * 0.85f)

            val hl = annots[1] as PDAnnotationTextMarkup
            assertEquals(8, hl.quadPoints.size)
            assertEquals(0.4f, hl.constantOpacity, 0.01f)
        }
    }

    @Test fun outlineIsFlattenedWithDepthAndPages() {
        val f = File.createTempFile("toc", ".pdf")
        PDDocument().use { d ->
            repeat(5) { d.addPage(PDPage(PDRectangle.A4)) }
            val outline = PDDocumentOutline()
            d.documentCatalog.documentOutline = outline
            fun item(title: String, page: Int) = PDOutlineItem().apply {
                this.title = title
                destination = PDPageFitDestination().apply { this.page = d.getPage(page) }
            }
            val ch1 = item("Capítulo 1", 0)
            ch1.addLast(item("Seção 1.1", 2))
            outline.addLast(ch1)
            outline.addLast(item("Capítulo 2", 4))
            d.save(f)
        }
        val entries = PDDocument.load(f).use { PdfOutline.read(it) }
        assertEquals(
            listOf(OutlineEntry("Capítulo 1", 0, 0), OutlineEntry("Seção 1.1", 2, 1), OutlineEntry("Capítulo 2", 4, 0)),
            entries
        )
    }

    @Test fun noOutlineIsEmpty() {
        assertEquals(emptyList<OutlineEntry>(), PDDocument.load(blank()).use { PdfOutline.read(it) })
    }
}
