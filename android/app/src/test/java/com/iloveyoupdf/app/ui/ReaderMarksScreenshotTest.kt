package com.iloveyoupdf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.reader.OutlineEntry
import com.iloveyoupdf.app.ui.reader.ReaderMarksPanel
import com.iloveyoupdf.app.ui.reader.ReaderMarksState
import com.iloveyoupdf.app.ui.reader.ResumePrompt
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Reader "Marcadores" panel and "Continuar na página N" prompt, light and dark (pt-BR). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class ReaderMarksScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) {
                Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper), contentAlignment = Alignment.BottomCenter) { content() }
            }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    private val outline = listOf(
        OutlineEntry("Introdução", 0, 0),
        OutlineEntry("1. Contrato de locação", 2, 0),
        OutlineEntry("1.1 Prazo e reajuste", 3, 1),
        OutlineEntry("1.2 Garantias", 5, 1),
        OutlineEntry("2. Assinaturas", 11, 0),
    )
    private val marks = ReaderMarksState(currentPage = 4, bookmarks = listOf(1, 4, 11), outline = outline)

    @Test fun bookmarksLight() = shot("reader_bookmarks_light", false) { ReaderMarksPanel(marks, {}, {}) }
    @Test fun bookmarksDark() = shot("reader_bookmarks_dark", true) { ReaderMarksPanel(marks, {}, {}) }
    @Test fun outlineLight() = shot("reader_outline_light", false) { ReaderMarksPanel(marks.copy(initialTab = 1), {}, {}) }
    @Test fun emptyDark() = shot("reader_marks_empty_dark", true) {
        ReaderMarksPanel(ReaderMarksState(currentPage = 0, bookmarks = emptyList(), outline = emptyList()), {}, {})
    }
    @Test fun resumeLight() = shot("reader_resume_light", false) {
        Column(Modifier.padding(24.dp)) { ResumePrompt(page = 41, dark = false, onResume = {}, onDismiss = {}) }
    }
    @Test fun resumeDark() = shot("reader_resume_dark", true) {
        Column(Modifier.padding(24.dp)) { ResumePrompt(page = 41, dark = true, onResume = {}, onDismiss = {}) }
    }
}
