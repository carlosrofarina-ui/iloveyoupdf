package com.iloveyoupdf.app.ui

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.ui.photo.PhotoActions
import com.iloveyoupdf.app.ui.photo.PhotoImage
import com.iloveyoupdf.app.ui.photo.PhotoMode
import com.iloveyoupdf.app.ui.photo.PhotoStep
import com.iloveyoupdf.app.ui.photo.PhotoTextContent
import com.iloveyoupdf.app.ui.photo.PhotoTextState
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Photo → Word / Translate, light and dark (pt-BR), written to android/docs/screenshots. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class PhotoTextScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent { IlypTheme(dark) { Box(Modifier.fillMaxSize()) { content() } } }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    private fun photo(seed: Int) = Bitmap.createBitmap(300, 400, Bitmap.Config.ARGB_8888).apply {
        val c = Canvas(this); c.drawColor(0xFFF3EFE6.toInt())
        val p = Paint().apply { color = 0xFF2E3440.toInt() }
        for (i in 0 until 12) c.drawRect(30f, 40f + i * 28f, 270f - (i * 31 + seed * 40) % 110, 50f + i * 28f, p)
    }.asImageBitmap()

    private val images by lazy { listOf(PhotoImage(null, photo(0)), PhotoImage(null, photo(1))) }

    @Test fun emptyLight() = shot("photo_empty_light", false) { PhotoTextContent(PhotoTextState(), PhotoActions()) }
    @Test fun wordWorkingDark() = shot("photo_word_working_dark", true) {
        PhotoTextContent(PhotoTextState(images, ocrLanguage = "por", step = PhotoStep.CONVERTING), PhotoActions())
    }
    @Test fun wordDoneLight() = shot("photo_word_done_light", false) {
        PhotoTextContent(PhotoTextState(images, wordFile = File("fotos_ocr.docx")), PhotoActions())
    }
    @Test fun translateSoonLight() = shot("photo_translate_soon_light", false) {
        PhotoTextContent(
            PhotoTextState(images, mode = PhotoMode.TRANSLATE, target = "en", comingSoon = true,
                recognized = "Contrato de locação\nCláusula 1ª: o locatário pagará o aluguel até o dia 5 de cada mês."),
            PhotoActions(),
        )
    }
    @Test fun translatedDark() = shot("photo_translated_dark", true) {
        PhotoTextContent(
            PhotoTextState(images, mode = PhotoMode.TRANSLATE, target = "en",
                recognized = "Contrato de locação\nCláusula 1ª: o locatário pagará o aluguel até o dia 5 de cada mês.",
                translated = "Lease agreement\nClause 1: the tenant will pay the rent by the 5th of each month."),
            PhotoActions(),
        )
    }
}
