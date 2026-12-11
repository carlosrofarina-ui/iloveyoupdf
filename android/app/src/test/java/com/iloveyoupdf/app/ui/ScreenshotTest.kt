package com.iloveyoupdf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.chethan616.clearpdf.ui.components.IlypBottomBar
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.tools.ToolCatalog
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Screenshots of the home and two tools, light and dark (pt-BR), written to
 * android/docs/screenshots by `./gradlew :app:testDebugUnitTest --tests '*ScreenshotTest*'`.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class ScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun out(name: String): String {
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        return File(dir, "$name.png").absolutePath
    }

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) {
                Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper)) {
                    content()
                }
            }
        }
        compose.onRoot().captureRoboImage(out(name))
    }

    @Composable
    private fun Home(dark: Boolean, online: Boolean = true) {
        Box(Modifier.fillMaxSize()) {
            IlypHomeScreen(onOpenTool = {}, onScan = {}, onOpenPdf = {}, onServerSettings = {}, online = online)
            IlypBottomBar(0, {}, dark, Modifier.align(Alignment.BottomCenter).navigationBarsPadding())
        }
    }

    @Test fun homeLight() = shot("home_light", false) { Home(false) }
    @Test fun homeDark() = shot("home_dark", true) { Home(true) }
    @Test fun homeOfflineLight() = shot("home_offline_light", false) { Home(false, online = false) }

    private val watermarkFiles = listOf(PickedFile("contrato-2026.pdf", 482_133, null))

    @Composable
    private fun Watermark() {
        val values = mutableStateMapOf("watermarkText" to "CONFIDENCIAL")
        RemoteToolContent(ToolCatalog.byId("watermark")!!, watermarkFiles, values, RunState.Uploading(62))
    }

    @Test fun watermarkLight() = shot("tool_watermark_light", false) { Watermark() }
    @Test fun watermarkDark() = shot("tool_watermark_dark", true) { Watermark() }

    @Composable
    private fun OcrDone() {
        RemoteToolContent(
            ToolCatalog.byId("ocr-pdf")!!, listOf(PickedFile("digitalizado.pdf", 1_204_000, null)),
            mutableStateMapOf(), RunState.Done(File("digitalizado_ocr.pdf"), "digitalizado_ocr.pdf", "application/pdf"),
        )
    }

    @Composable
    private fun OcrLanguages() {
        RemoteToolContent(
            ToolCatalog.byId("ocr-pdf")!!, listOf(PickedFile("contrato-escaneado.pdf", 2_310_000, null)),
            androidx.compose.runtime.remember { mutableStateMapOf("languages" to "jpn") }, RunState.Idle,
        )
    }

    @Test fun ocrLanguagesLight() = shot("tool_ocr_languages_light", false) { OcrLanguages() }
    @Test fun ocrLanguagesDark() = shot("tool_ocr_languages_dark", true) { OcrLanguages() }

    @Test fun ocrLight() = shot("tool_ocr_done_light", false) { OcrDone() }
    @Test fun ocrDark() = shot("tool_ocr_done_dark", true) { OcrDone() }


    @Test fun offlineToolLight() = shot("tool_offline_light", false) {
        RemoteToolContent(
            ToolCatalog.byId("pdf-to-word")!!, listOf(PickedFile("relatorio.pdf", 820_000, null)),
            androidx.compose.runtime.remember { mutableStateMapOf() }, RunState.Idle, online = false,
        )
    }

    @Test fun offlineQueuedDark() = shot("tool_offline_queued_dark", true) {
        RemoteToolContent(ToolCatalog.byId("pdf-to-word")!!, emptyList(), androidx.compose.runtime.remember { mutableStateMapOf() }, RunState.Idle, online = false, queued = true)
    }
}
