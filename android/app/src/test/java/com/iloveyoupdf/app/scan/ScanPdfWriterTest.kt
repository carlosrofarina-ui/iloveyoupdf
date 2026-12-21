package com.iloveyoupdf.app.scan

import android.graphics.Bitmap
import android.graphics.Color
import androidx.test.core.app.ApplicationProvider
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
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
class ScanPdfWriterTest {
    private val context get() = ApplicationProvider.getApplicationContext<android.content.Context>()

    @Before fun init() = PDFBoxResourceLoader.init(context)

    private fun page(w: Int, h: Int, color: Int) =
        Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }

    private fun textOfEachPage(file: File): List<String> = PDDocument.load(file).use { doc ->
        for (page in doc.pages) {
            val images = page.resources.xObjectNames.map { page.resources.getXObject(it) }
                .filterIsInstance<com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject>()
            assertEquals(1, images.count { it.width == 2100 && it.height == 396 })
        }
        (1..doc.numberOfPages).map { n ->
            PDFTextStripper().apply { startPage = n; endPage = n }.getText(doc)
        }
    }

    private fun write(format: PageFormat, pages: List<Bitmap>): File {
        val out = File.createTempFile("scan", ".pdf")
        out.outputStream().use { ScanPdfWriter(context).write(pages, format, ImageQuality.MEDIUM, it) }
        return out
    }

    @Test fun everyPageCarriesTheLogoA4() {
        val file = write(PageFormat.A4, listOf(page(600, 800, Color.WHITE), page(800, 600, Color.LTGRAY), page(500, 700, Color.BLUE)))
        val texts = textOfEachPage(file)
        assertEquals(3, texts.size)
        texts.forEach { assertTrue("watermark on every page: $it", !it.contains("iloveyoupdf.org")) }
    }

    @Test fun everyPageCarriesTheLogoLetterAndFit() {
        for (format in listOf(PageFormat.LETTER, PageFormat.FIT)) {
            val texts = textOfEachPage(write(format, listOf(page(600, 800, Color.WHITE), page(640, 480, Color.RED))))
            assertEquals(2, texts.size)
            texts.forEach { assertTrue("$format: $it", !it.contains("iloveyoupdf.org")) }
        }
    }

    @Test fun pageSizesMatchTheChosenFormat() {
        PDDocument.load(write(PageFormat.LETTER, listOf(page(600, 800, Color.WHITE)))).use { doc ->
            val box = doc.getPage(0).mediaBox
            assertEquals(612f, box.width, 0.5f)
            assertEquals(792f, box.height, 0.5f)
        }
    }

    @Test fun batchWritesOneNamedPdfPerImageEachWatermarked() {
        val now = java.util.Calendar.getInstance().apply { clear(); set(2026, 11, 11, 2, 35, 7) }.time
        val dir = kotlin.io.path.createTempDirectory("batch").toFile()
        val pages = listOf(page(600, 800, Color.WHITE), page(600, 800, Color.GRAY), page(800, 600, Color.CYAN))
        val files = ScanExporter(context, dir).export(pages.map { b -> { b } }, ExportSettings(mode = OutputMode.PDF_PER_IMAGE), now)
        assertEquals(
            listOf("iloveyoupdf.org-2026-12-11_02-35-07-01.pdf", "iloveyoupdf.org-2026-12-11_02-35-07-02.pdf", "iloveyoupdf.org-2026-12-11_02-35-07-03.pdf"),
            files.map { it.name },
        )
        files.forEach { f ->
            val texts = textOfEachPage(f)
            assertEquals(1, texts.size)
            assertTrue(!texts[0].contains("iloveyoupdf.org"))
        }
    }

    @Test fun singleModeWritesOnePdfWithAllPages() {
        val now = java.util.Calendar.getInstance().apply { clear(); set(2026, 11, 11, 2, 35, 7) }.time
        val dir = kotlin.io.path.createTempDirectory("single").toFile()
        val pages = listOf(page(600, 800, Color.WHITE), page(600, 800, Color.GRAY))
        val files = ScanExporter(context, dir).export(pages.map { b -> { b } }, ExportSettings(), now)
        assertEquals(listOf("iloveyoupdf.org-2026-12-11_02-35-07.pdf"), files.map { it.name })
        assertEquals(2, textOfEachPage(files[0]).count { !it.contains("iloveyoupdf.org") })
    }

    @Test fun perspectiveCropStraightensToQuadSize() {
        val src = page(1000, 1000, Color.WHITE)
        val out = ScanImageProcessor.apply(src, PageEdit(crop = Quad(Pt(0.1f, 0.1f), Pt(0.9f, 0.05f), Pt(0.95f, 0.9f), Pt(0.05f, 0.95f)), rotation = 90))
        // straightened to the longest edges (901 x 851), then a quarter turn swaps them
        assertEquals(851, out.width)
        assertEquals(901, out.height)
        val rect = ScanImageProcessor.apply(src, PageEdit(crop = Quad.rect(0f, 0f, 0.5f, 0.25f)))
        assertEquals(500, rect.width)
        assertEquals(250, rect.height)
    }

    @Test fun ocrWordsBecomeAnInvisibleSearchableLayerAndASidecarText() {
        val now = java.util.Calendar.getInstance().apply { clear(); set(2026, 11, 11, 2, 35, 7) }.time
        val dir = kotlin.io.path.createTempDirectory("ocr").toFile()
        val words = listOf(
            com.kyant.pdfcore.searchable.InvisibleWord("Contrato", 0.1f, 0.1f, 0.4f, 0.15f),
            com.kyant.pdfcore.searchable.InvisibleWord("aluguel", 0.45f, 0.1f, 0.7f, 0.15f),
        )
        val files = ScanExporter(context, dir).export(listOf({ page(600, 800, Color.WHITE) }), ExportSettings(), now, ocr = { words })
        val text = textOfEachPage(files[0])[0]
        assertTrue(text, text.contains("Contrato") && text.contains("aluguel"))
        assertEquals("Contrato aluguel", File(dir, "iloveyoupdf.org-2026-12-11_02-35-07.txt").readText())
    }

    @Test fun ocrOffWritesNoTextLayer() {
        val dir = kotlin.io.path.createTempDirectory("noocr").toFile()
        val files = ScanExporter(context, dir).export(
            listOf({ page(600, 800, Color.WHITE) }), ExportSettings(ocr = false),
            ocr = { listOf(com.kyant.pdfcore.searchable.InvisibleWord("Segredo", 0.1f, 0.1f, 0.4f, 0.15f)) },
        )
        assertTrue(!textOfEachPage(files[0])[0].contains("Segredo"))
    }

    @Test fun bookModeSplitsEachPhotoIntoTwoPages() {
        val dir = kotlin.io.path.createTempDirectory("book").toFile()
        val spread = page(800, 500, Color.WHITE).apply {
            for (x in 390 until 410) for (y in 0 until 500) setPixel(x, y, Color.DKGRAY)
        }
        val files = ScanExporter(context, dir).export(listOf({ spread }), ExportSettings(ocr = false), mode = ScanMode.BOOK)
        assertEquals(2, textOfEachPage(files[0]).size)
    }

    @Test fun idModePutsFrontAndBackOnOnePage() {
        val dir = kotlin.io.path.createTempDirectory("id").toFile()
        val files = ScanExporter(context, dir).export(
            listOf({ page(856, 540, Color.BLUE) }, { page(856, 540, Color.RED) }), ExportSettings(ocr = false), mode = ScanMode.ID_CARD,
        )
        assertEquals(1, textOfEachPage(files[0]).size)
    }
}
