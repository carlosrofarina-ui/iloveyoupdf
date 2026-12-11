package com.iloveyoupdf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.share.SharedFile
import com.iloveyoupdf.app.ui.share.ShareTargetScreen
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** "Shared with the app" screen, light and dark (pt-BR). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class ShareScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) { Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper)) { content() } }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    private val onePdf = listOf(SharedFile("Contrato.pdf", "application/pdf", "content://x/1"))
    private val photos = (1..3).map { SharedFile("IMG_2026120$it.jpg", "image/jpeg", "content://x/$it") }

    @Test fun pdfLight() = shot("share_pdf_light", false) { ShareTargetScreen(onePdf, {}, {}) }
    @Test fun pdfDark() = shot("share_pdf_dark", true) { ShareTargetScreen(onePdf, {}, {}) }
    @Test fun photosLight() = shot("share_photos_light", false) { ShareTargetScreen(photos, {}, {}) }
}
