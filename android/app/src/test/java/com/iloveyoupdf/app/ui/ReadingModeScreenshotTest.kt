package com.iloveyoupdf.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.reader.ReadAloudState
import com.iloveyoupdf.app.reader.ReaderPrefs
import com.iloveyoupdf.app.reader.ReaderTheme
import com.iloveyoupdf.app.reader.Reflow
import com.iloveyoupdf.app.reader.ReflowLine
import com.iloveyoupdf.app.reader.VoiceOption
import com.iloveyoupdf.app.reader.buildUtterances
import com.iloveyoupdf.app.ui.reader.ReadItem
import com.iloveyoupdf.app.ui.reader.ReadingModeContent
import com.iloveyoupdf.app.ui.reader.readItems
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Reading mode + read aloud, light / sepia / dark (pt-BR), written to android/docs/screenshots. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class ReadingModeScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent { IlypTheme(dark) { Box(Modifier.fillMaxSize()) { content() } } }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    private fun l(t: String, top: Float, h: Float = 0.02f, right: Float = 0.9f) = ReflowLine(t, 0.1f, top, right, top + h)

    private val blocks = Reflow.page(
        1, listOf(
            l("Contrato de locação residencial", 0.05f, h = 0.035f),
            l("O locatário pagará o aluguel até o dia 5 de cada mês, por transferência ou boleto. O atraso gera multa", 0.12f),
            l("de 2% e juros de 1% ao mês. As partes elegem o foro da comarca do imóvel.", 0.143f, right = 0.7f),
            l("Cláusula 2", 0.2f, h = 0.03f),
            l("O imóvel destina-se exclusivamente a uso residencial e não poderá ser sublocado sem autorização por", 0.25f),
            l("escrito do locador. A devolução ocorrerá nas mesmas condições da vistoria inicial.", 0.273f, right = 0.6f),
        )
    )
    private val utterances = buildUtterances(blocks)
    private val playing = ReadAloudState(
        title = "contrato.pdf", utterances = utterances, index = 2, playing = true, ready = true, rate = 1.25f,
        language = "pt", voices = listOf(VoiceOption("pt-br-x-afs-local", "português (Brasil) · afs", "pt")),
    )

    @Test fun itemsHaveOneHeaderPerPage() {
        val items = readItems(blocks)
        assertEquals(1, items.count { it is ReadItem.PageHeader })
        assertEquals(blocks.size + 1, items.size)
    }

    @Test fun readingLight() = shot("reader_playing_light", false) {
        ReadingModeContent("contrato.pdf", readItems(blocks), false, ReaderPrefs(), playing, showSettings = false)
    }

    @Test fun readingSepiaSettings() = shot("reader_settings_sepia", false) {
        ReadingModeContent(
            "contrato.pdf", readItems(blocks), false, ReaderPrefs(theme = ReaderTheme.SEPIA, fontSize = 20), playing.copy(playing = false),
            showSettings = true,
        )
    }

    @Test fun readingDarkSans() = shot("reader_playing_dark", true) {
        ReadingModeContent("contrato.pdf", readItems(blocks), false, ReaderPrefs(theme = ReaderTheme.DARK, serif = false), playing, showSettings = false)
    }

    @Test fun noTextLight() = shot("reader_no_text_light", false) {
        ReadingModeContent("digitalizado.pdf", emptyList(), false, ReaderPrefs(), ReadAloudState(), showSettings = false)
    }
}
