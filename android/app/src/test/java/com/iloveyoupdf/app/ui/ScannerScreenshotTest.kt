package com.iloveyoupdf.app.ui

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.scan.ExportSettings
import com.iloveyoupdf.app.scan.ImageQuality
import com.iloveyoupdf.app.scan.OutputMode
import com.iloveyoupdf.app.scan.PageEdit
import com.iloveyoupdf.app.scan.PageFormat
import com.iloveyoupdf.app.scan.Pt
import com.iloveyoupdf.app.scan.Quad
import com.iloveyoupdf.app.scan.ScanFilter
import com.iloveyoupdf.app.ui.scan.CropMode
import com.iloveyoupdf.app.ui.scan.PageEditor
import com.iloveyoupdf.app.ui.scan.ScanPage
import com.iloveyoupdf.app.ui.scan.ScannerContent
import com.iloveyoupdf.app.ui.scan.ScannerState
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Scanner screens, light and dark (pt-BR), written to android/docs/screenshots. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class ScannerScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) {
                Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper)) { content() }
            }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    /** A fake photographed page: a tilted sheet with text lines on a desk. */
    private fun photo(seed: Int): Bitmap = Bitmap.createBitmap(600, 800, Bitmap.Config.ARGB_8888).apply {
        val c = Canvas(this)
        c.drawColor(0xFF8D7B68.toInt())
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        c.save(); c.rotate(-4f + seed, 300f, 400f)
        p.color = 0xFFF8F4EC.toInt(); c.drawRect(70f, 60f, 530f, 740f, p)
        p.color = 0xFF2E3440.toInt()
        for (i in 0 until 14) c.drawRect(110f, 120f + i * 42f, 490f - (i * 37 + seed * 50) % 160, 132f + i * 42f, p)
        p.color = 0xFFFF2D46.toInt(); c.drawCircle(430f, 660f, 34f, p)
        c.restore()
    }

    private val pages by lazy {
        listOf(
            ScanPage(1, null, photo(0), PageEdit(crop = Quad(Pt(0.1f, 0.06f), Pt(0.9f, 0.08f), Pt(0.88f, 0.94f), Pt(0.12f, 0.92f)), filter = ScanFilter.ENHANCED)),
            ScanPage(2, null, photo(1), PageEdit(filter = ScanFilter.BLACK_WHITE)),
            ScanPage(3, null, photo(2), PageEdit(filter = ScanFilter.GRAYSCALE, rotation = 90)),
        )
    }

    @Test fun emptyLight() = shot("scanner_empty_light", false) { ScannerContent(ScannerState()) }
    @Test fun emptyDark() = shot("scanner_empty_dark", true) { ScannerContent(ScannerState()) }

    @Test fun pagesLight() = shot("scanner_pages_light", false) { ScannerContent(ScannerState(pages)) }
    @Test fun pagesDark() = shot("scanner_pages_dark", true) { ScannerContent(ScannerState(pages)) }

    private val batch get() = ScannerState(
        pages,
        settings = ExportSettings(PageFormat.LETTER, ImageQuality.LOW, OutputMode.PDF_PER_IMAGE),
        results = (1..3).map { File("iloveyoupdf.org-2026-12-11_02-35-07-0$it.pdf") },
    )

    @Test fun batchDoneLight() = shot("scanner_batch_done_light", false) { ScannerContent(batch) }
    @Test fun batchDoneDark() = shot("scanner_batch_done_dark", true) { ScannerContent(batch) }

    @Composable
    private fun Editor(mode: CropMode) {
        val edit = if (mode == CropMode.CORNERS) pages[0].edit else PageEdit(crop = Quad.rect(0.1f, 0.12f, 0.9f, 0.8f), filter = ScanFilter.ORIGINAL)
        PageEditor(pages[0].source, edit, pageCount = 3, onCancel = {}, onApply = { _, _ -> }, initialMode = mode)
    }

    @Test fun cornersLight() = shot("scanner_crop_corners_light", false) { Editor(CropMode.CORNERS) }
    @Test fun cornersDark() = shot("scanner_crop_corners_dark", true) { Editor(CropMode.CORNERS) }
    @Test fun rectLight() = shot("scanner_crop_rect_light", false) { Editor(CropMode.RECT) }
    @Test fun rectDark() = shot("scanner_crop_rect_dark", true) { Editor(CropMode.RECT) }

    @Test fun processingLight() = shot("scanner_processing_light", false) { ScannerContent(ScannerState(pages, busy = true)) }
    @Test fun processingDark() = shot("scanner_processing_dark", true) { ScannerContent(ScannerState(pages, busy = true)) }
}
