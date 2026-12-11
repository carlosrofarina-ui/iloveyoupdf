package com.iloveyoupdf.app.edit

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import com.chethan616.clearpdf.ui.viewmodel.ExportOverlay
import com.chethan616.clearpdf.ui.viewmodel.NormalizedPoint
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.cos.COSName
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDResources
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationText
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDAcroForm
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDTextField
import com.tom_roush.pdfbox.text.PDFTextStripper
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
class PdfEditExportTest {
    private val context get() = ApplicationProvider.getApplicationContext<Context>()

    @Before fun init() = PDFBoxResourceLoader.init(context)

    /** A blank A4 PDF, optionally with one AcroForm text field "nome". */
    private fun source(withForm: Boolean = false): File {
        val f = File.createTempFile("src", ".pdf")
        PDDocument().use { doc ->
            val page = PDPage(PDRectangle.A4); doc.addPage(page)
            if (withForm) {
                val form = PDAcroForm(doc)
                doc.documentCatalog.acroForm = form
                val res = PDResources(); res.put(COSName.getPDFName("Helv"), PDType1Font.HELVETICA)
                form.defaultResources = res
                form.defaultAppearance = "/Helv 12 Tf 0 g"
                val field = PDTextField(form); field.partialName = "nome"
                field.defaultAppearance = "/Helv 12 Tf 0 g"
                val widget = field.widgets[0]
                widget.rectangle = PDRectangle(50f, 700f, 200f, 20f); widget.page = page
                page.annotations.add(widget)
                form.fields.add(field)
            }
            doc.save(f)
        }
        return f
    }

    private fun export(src: File, overlays: List<ExportOverlay>): File {
        val out = File.createTempFile("out", ".pdf")
        PdfEditExport.export(context, Uri.fromFile(src), mapOf(0 to overlays), Uri.fromFile(out))
        return out
    }

    private fun contentOf(file: File): String = PDDocument.load(file).use { doc ->
        doc.getPage(0).contentStreams.asSequence().joinToString("\n") { it.createInputStream().bufferedReader(Charsets.ISO_8859_1).readText() }
    }

    @Test fun insertedTextIsRealSearchableText() {
        val out = export(source(), listOf(ExportOverlay.TextStamp(NormalizedPoint(0.1f, 0.1f), "Aprovado em 11/12", Color.RED, 0.02f)))
        val text = PDDocument.load(out).use { PDFTextStripper().getText(it) }
        assertTrue(text, text.contains("Aprovado em 11/12"))
    }

    @Test fun drawingHighlightAndShapesBecomeVectorPaths() {
        val pts = listOf(NormalizedPoint(0.1f, 0.5f), NormalizedPoint(0.3f, 0.52f), NormalizedPoint(0.5f, 0.5f))
        val out = export(source(), listOf(
            ExportOverlay.Stroke(pts, Color.BLUE, 0.004f, 1f),
            ExportOverlay.Stroke(pts, Color.YELLOW, 0.02f, 0.35f), // highlight: wide, translucent
            ExportOverlay.RectShape(NormalizedPoint(0.1f, 0.6f), NormalizedPoint(0.4f, 0.7f), Color.RED, 1f, false),
            ExportOverlay.OvalShape(NormalizedPoint(0.5f, 0.6f), NormalizedPoint(0.8f, 0.7f), Color.GREEN, 1f, true),
            ExportOverlay.LineShape(NormalizedPoint(0.1f, 0.8f), NormalizedPoint(0.6f, 0.85f), Color.BLACK, 0.003f, 1f, true),
        ))
        val cs = contentOf(out)
        assertTrue("rect", Regex("""\bre\b""").containsMatchIn(cs))
        assertTrue("curves (ellipse)", Regex("""\bc\b""").containsMatchIn(cs))
        assertTrue("strokes", Regex("""\bS\b""").containsMatchIn(cs))
        assertTrue("fill", Regex("""\bf\b""").containsMatchIn(cs))
        assertTrue("translucent highlight uses an ExtGState", Regex("""/\w+ gs""").containsMatchIn(cs))
    }

    @Test fun imageStampIsEmbedded() {
        val bmp = Bitmap.createBitmap(40, 20, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.MAGENTA) }
        val out = export(source(), listOf(ExportOverlay.ImageStamp(bmp, NormalizedPoint(0.2f, 0.2f), NormalizedPoint(0.5f, 0.3f))))
        PDDocument.load(out).use { doc ->
            val names = doc.getPage(0).resources.xObjectNames.toList()
            assertEquals(1, names.size)
            assertTrue(doc.getPage(0).resources.isImageXObject(names[0]))
        }
    }

    @Test fun stickyNoteIsARealAnnotation() {
        val out = export(source(), listOf(ExportOverlay.NoteStamp(NormalizedPoint(0.5f, 0.5f), "Revisar cláusula 3", Color.YELLOW)))
        PDDocument.load(out).use { doc ->
            val note = doc.getPage(0).annotations.filterIsInstance<PDAnnotationText>().single()
            assertEquals("Revisar cláusula 3", note.contents)
        }
    }

    @Test fun acroFormFieldIsFilled() {
        val out = export(source(withForm = true), listOf(ExportOverlay.FormValue("nome", "Maria Silva")))
        PDDocument.load(out).use { doc ->
            assertEquals("Maria Silva", doc.documentCatalog.acroForm.getField("nome").valueAsString)
        }
    }

    @Test fun overlaysOnMissingPagesAreIgnored() {
        val out = File.createTempFile("out", ".pdf")
        PdfEditExport.export(context, Uri.fromFile(source()), mapOf(5 to listOf(ExportOverlay.TextStamp(NormalizedPoint(0f, 0f), "x", Color.BLACK, 0.02f))), Uri.fromFile(out))
        PDDocument.load(out).use { assertEquals(1, it.numberOfPages) }
    }
}
