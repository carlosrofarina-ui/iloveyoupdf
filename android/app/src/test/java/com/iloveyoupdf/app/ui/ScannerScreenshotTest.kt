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
import androidx.compose.ui.test.performTouchInput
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

    @Test fun cornersExpandedLight() = shot("scanner_crop_options_light", false) {
        PageEditor(pages[0].source, pages[0].edit, pageCount = 3, onCancel = {}, onApply = { _, _ -> }, initialExpanded = true)
    }

    /** "Detectar de novo" on the fake photo: the detected outline sits on the sheet. */
    @Test fun detectedLight() = shot("scanner_crop_detected_light", false) {
        val src = photo(0)
        val q = com.iloveyoupdf.app.scan.ScanImageProcessor.detectPage(src)!!
        PageEditor(src, PageEdit(crop = q), pageCount = 1, onCancel = {}, onApply = { _, _ -> })
    }

    /** Dragging a corner: handle grows and the loupe appears, away from the finger. */
    @Test fun draggingCornerDark() {
        shot("scanner_crop_drag_dark", true) { Editor(CropMode.CORNERS) }
        val root = compose.onRoot()
        root.performTouchInput {
            // tl corner of the page sits near the top-left of the photo area
            down(androidx.compose.ui.geometry.Offset(width * 0.15f, height * 0.20f))
            moveBy(androidx.compose.ui.geometry.Offset(12f, 10f))
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots")
        root.captureRoboImage(File(dir, "scanner_crop_drag_dark.png").absolutePath)
        root.performTouchInput { up() }
    }

    @Test fun processingLight() = shot("scanner_processing_light", false) { ScannerContent(ScannerState(pages, busy = true)) }
    @Test fun processingDark() = shot("scanner_processing_dark", true) { ScannerContent(ScannerState(pages, busy = true)) }

    /** A printed test with blue-pen answers and a crease shadow. */
    private fun exam(): Bitmap = Bitmap.createBitmap(600, 800, Bitmap.Config.ARGB_8888).apply {
        val c = Canvas(this); c.drawColor(0xFFF6F4EE.toInt())
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0xFF1C1C1E.toInt()
        for (i in 0 until 9) c.drawRect(60f, 80f + i * 76f, 520f - (i * 41) % 180, 92f + i * 76f, p)
        p.color = 0xFF2A4FB0.toInt(); p.strokeWidth = 6f; p.style = Paint.Style.STROKE
        for (i in 0 until 8) c.drawLine(80f, 120f + i * 76f, 420f - (i * 29) % 140, 112f + i * 76f, p)
        p.style = Paint.Style.FILL; p.color = 0x22000000; c.drawRect(290f, 0f, 320f, 800f, p) // crease
    }

    /** A projected slide in a dark room, at an angle. */
    private fun slide(): Bitmap = Bitmap.createBitmap(800, 600, Bitmap.Config.ARGB_8888).apply {
        val c = Canvas(this); c.drawColor(0xFF221F27.toInt())
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFB9BCC4.toInt() }
        val path = android.graphics.Path().apply { moveTo(120f, 90f); lineTo(690f, 130f); lineTo(710f, 500f); lineTo(90f, 470f); close() }
        c.drawPath(path, p)
        p.color = 0xFF6B6F7A.toInt()
        for (i in 0 until 5) c.drawRect(200f, 180f + i * 55f, 600f - i * 40f, 200f + i * 55f, p)
    }

    private val examPages by lazy {
        val e = exam()
        listOf(ScanPage(1, null, e, PageEdit(mode = com.iloveyoupdf.app.scan.ScanMode.EXAM, cleanups = setOf(com.iloveyoupdf.app.scan.Cleanup.CREASES))))
    }

    @Test fun examModeLight() = shot("scanner_mode_exam_light", false) {
        ScannerContent(ScannerState(examPages, mode = com.iloveyoupdf.app.scan.ScanMode.EXAM))
    }

    @Test fun examEditorDark() = shot("scanner_exam_editor_dark", true) {
        PageEditor(exam(), examPages[0].edit, pageCount = 1, onCancel = {}, onApply = { _, _ -> })
    }

    @Test fun slidesModeLight() = shot("scanner_mode_slides_light", false) {
        val src = slide()
        val crop = com.iloveyoupdf.app.scan.ScanImageProcessor.detectScreen(src)!!
        ScannerContent(ScannerState(listOf(ScanPage(1, null, src, PageEdit(crop = crop, mode = com.iloveyoupdf.app.scan.ScanMode.SLIDES))), mode = com.iloveyoupdf.app.scan.ScanMode.SLIDES))
    }

    @Test fun slidesEditorLight() = shot("scanner_slides_editor_light", false) {
        val src = slide()
        PageEditor(src, PageEdit(crop = com.iloveyoupdf.app.scan.ScanImageProcessor.detectScreen(src)!!, mode = com.iloveyoupdf.app.scan.ScanMode.SLIDES), 1, {}, { _, _ -> })
    }

    @Test fun newModesLight() = shot("scanner_modes_v2_light", false) {
        ScannerContent(ScannerState(pages, mode = com.iloveyoupdf.app.scan.ScanMode.BOOK))
    }

    @Test fun bookRightToLeftDark() = shot("scanner_book_rtl_dark", true) {
        ScannerContent(ScannerState(pages, mode = com.iloveyoupdf.app.scan.ScanMode.BOOK, settings = com.iloveyoupdf.app.scan.ExportSettings(bookRightToLeft = true)))
    }

    @Test fun newModesDark() = shot("scanner_modes_v2_dark", true) {
        ScannerContent(ScannerState(pages, mode = com.iloveyoupdf.app.scan.ScanMode.ID_CARD))
    }

    @Test fun shadowsEditorLight() = shot("scanner_shadows_editor_light", false) {
        PageEditor(pages[0].source, pages[0].edit.copy(cleanups = setOf(com.iloveyoupdf.app.scan.Cleanup.SHADOWS)), pageCount = 3, onCancel = {}, onApply = { _, _ -> })
    }
}
