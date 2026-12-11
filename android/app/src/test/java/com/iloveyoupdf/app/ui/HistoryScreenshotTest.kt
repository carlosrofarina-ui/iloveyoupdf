package com.iloveyoupdf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.history.HistoryItem
import com.iloveyoupdf.app.ui.history.HistoryContent
import com.iloveyoupdf.app.ui.history.HistoryFilter
import com.iloveyoupdf.app.ui.history.HistoryUiState
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** History / recents screen, light and dark (pt-BR), written to android/docs/screenshots. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class HistoryScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) { Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper)) { content() } }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    private val t = 1_765_400_000_000L
    private val items = listOf(
        HistoryItem(1, "file:///1", "iloveyoupdf.org-2026-12-11_09-12-03.pdf", "Contas", true, t, t, 412_000, "application/pdf", HistoryItem.SOURCE_GENERATED, true),
        HistoryItem(2, "content://2", "Contrato de aluguel.pdf", "Casa", false, t, t - 3_600_000, 1_800_000, "application/pdf"),
        HistoryItem(3, "content://3", "recibo-farmacia.jpg", "", false, t, t - 86_400_000, 230_000, "image/jpeg"),
        HistoryItem(4, "file:///4", "iloveyoupdf_Compressed_20261210.pdf", "", true, t, t - 172_800_000, 96_000, "application/pdf", HistoryItem.SOURCE_GENERATED),
    )
    private val full = HistoryUiState(items = items, folders = listOf("Casa", "Contas"))

    @Test fun listLight() = shot("history_list_light", false) { HistoryContent(full) }
    @Test fun listDark() = shot("history_list_dark", true) { HistoryContent(full) }
    @Test fun searchLight() = shot("history_search_light", false) {
        HistoryContent(HistoryUiState(query = "aluguel", items = items.subList(1, 2), folders = full.folders))
    }
    @Test fun favoritesDark() = shot("history_favorites_dark", true) {
        HistoryContent(HistoryUiState(filter = HistoryFilter.Favorites, items = items.filter { it.favorite }, folders = full.folders))
    }
    @Test fun emptyLight() = shot("history_empty_light", false) { HistoryContent(HistoryUiState()) }
}
