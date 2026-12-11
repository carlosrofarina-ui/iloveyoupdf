package com.iloveyoupdf.app.sign

import android.graphics.Bitmap
import android.graphics.Color
import androidx.test.core.app.ApplicationProvider
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.contentstream.operator.Operator
import com.tom_roush.pdfbox.cos.COSNumber
import com.tom_roush.pdfbox.pdfparser.PDFStreamParser
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class PdfSignerTest {
    private val context get() = ApplicationProvider.getApplicationContext<android.content.Context>()

    @Before fun init() = PDFBoxResourceLoader.init(context)

    private fun blankPdf(vararg rotations: Int): File {
        val f = File.createTempFile("input", ".pdf")
        PDDocument().use { doc ->
            rotations.forEach { r -> doc.addPage(PDPage(PDRectangle.A4).apply { rotation = r }) }
            doc.save(f)
        }
        return f
    }

    private val sig = Bitmap.createBitmap(200, 100, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.BLUE) }

    /** The operands of every `cm` on [page], minus the identity one drawImage(…, 0, 0, 1, 1) adds. */
    private fun cms(doc: PDDocument, page: Int): List<List<Float>> {
        val tokens = PDFStreamParser(doc.getPage(page)).apply { parse() }.tokens
        return tokens.indices.filter { (tokens[it] as? Operator)?.name == "cm" }
            .map { i -> (i - 6 until i).map { (tokens[it] as COSNumber).floatValue() } }
            .filterNot { it == listOf(1f, 0f, 0f, 1f, 0f, 0f) }
    }

    private fun images(doc: PDDocument, page: Int) =
        doc.getPage(page).resources?.let { res -> res.xObjectNames.count { res.getXObject(it) is PDImageXObject } } ?: 0

    @Test fun signaturesLandAtTheExactPointsOnTheChosenPages() {
        val input = blankPdf(0, 0)
        val out = File.createTempFile("output", ".pdf")
        val box = NormRect(0.6f, 0.85f, 0.3f, 0.3f * (595.27563f / 841.8898f) / 2f)
        out.outputStream().use { PdfSigner(context).sign(input, listOf(Placement(1, sig, box), Placement(1, sig, NormRect(0f, 0f, 0.1f, 0.05f))), it) }
        PDDocument.load(out).use { doc ->
            assertEquals(0, images(doc, 0))
            assertEquals(1, images(doc, 1)) // the same bitmap is embedded once
            val expected = SignGeometry.imageMatrix(SignGeometry.toPdf(box, PdfPageBox(0f, 0f, 595.27563f, 841.8898f, 0)), 0)
            val found = cms(doc, 1)
            assertEquals(2, found.size)
            found[0].zip(expected.toList()).forEach { (a, e) -> assertEquals(e, a, 0.01f) }
            // 0.6 of the width from the left, 0.85 + h of the height from the top
            assertEquals(595.27563f * 0.6f, found[0][4], 0.01f)
        }
    }

    @Test fun rotatedPagesGetARotatedMatrix() {
        val input = blankPdf(90)
        val out = File.createTempFile("output", ".pdf")
        out.outputStream().use { PdfSigner(context).sign(input, listOf(Placement(0, sig, NormRect(0.1f, 0.1f, 0.2f, 0.1f))), it) }
        PDDocument.load(out).use { doc ->
            val m = cms(doc, 0).single()
            assertEquals(0f, m[0], 0.001f)
            assertTrue("rotated: b > 0", m[1] > 0f)
        }
    }

    @Test fun pageBoxesReportCropAndRotation() {
        val boxes = PdfSigner(context).pageBoxes(blankPdf(0, 90))
        assertEquals(2, boxes.size)
        assertEquals(90, boxes[1].rotation)
        assertEquals(841.8898f to 595.27563f, boxes[1].shownSize)
    }

    @Test fun imageInputBecomesAOnePagePdf() {
        val photo = Bitmap.createBitmap(1200, 1600, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }
        val f = File.createTempFile("image", ".pdf")
        PdfSigner.imageToPdf(context, photo, f)
        PDDocument.load(f).use { doc ->
            assertEquals(1, doc.numberOfPages)
            assertEquals(631.5f, doc.getPage(0).mediaBox.width, 0.5f)
            assertEquals(842f, doc.getPage(0).mediaBox.height, 0.5f)
        }
    }
}
