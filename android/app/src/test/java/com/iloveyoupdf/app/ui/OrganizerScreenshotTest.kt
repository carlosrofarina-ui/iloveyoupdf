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
import com.iloveyoupdf.app.history.HistoryTag
import com.iloveyoupdf.app.ui.history.HistoryContent
import com.iloveyoupdf.app.ui.history.HistoryFilter
import com.iloveyoupdf.app.ui.history.HistoryUiState
import com.iloveyoupdf.app.ui.history.TagEditDialog
import com.iloveyoupdf.app.ui.vault.VaultListContent
import com.iloveyoupdf.app.ui.vault.VaultLockContent
import com.iloveyoupdf.app.ui.vault.VaultSetupContent
import com.iloveyoupdf.app.vault.VaultItem
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** "Meus PDFs" (tags, multi-select, OCR hint) and the vault, light and dark (pt-BR), in android/docs/screenshots. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class OrganizerScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) { Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper)) { content() } }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    private val t = 1_765_400_000_000L
    private val tags = listOf(HistoryTag(1, "Notas fiscais", 0xFFD6243A), HistoryTag(2, "Contratos", 0xFF1E7A4F), HistoryTag(3, "Casa", 0xFF2F5FC4))
    private val items = listOf(
        HistoryItem(1, "file:///1", "NF-e 4512 mercado.pdf", "Contas", true, t, t, 412_000, "application/pdf", HistoryItem.SOURCE_GENERATED, true, t, listOf(1L)),
        HistoryItem(2, "content://2", "Contrato de aluguel.pdf", "Casa", false, t, t - 3_600_000, 1_800_000, "application/pdf", indexedAt = t, hasText = true, tagIds = listOf(2L, 3L)),
        HistoryItem(3, "content://3", "recibo-farmacia-foto.pdf", "", false, t, t - 86_400_000, 230_000, "application/pdf", indexedAt = t),
        HistoryItem(4, "file:///4", "iloveyoupdf_Compressed_20261210.pdf", "", true, t, t - 172_800_000, 96_000, "application/pdf", HistoryItem.SOURCE_GENERATED),
    )
    private val full = HistoryUiState(items = items, folders = listOf("Casa", "Contas"), tags = tags)

    @Test fun libraryLight() = shot("organizer_library_light", false) { HistoryContent(full) }
    @Test fun libraryDark() = shot("organizer_library_dark", true) { HistoryContent(full) }
    @Test fun tagFilterLight() = shot("organizer_tag_filter_light", false) {
        HistoryContent(full.copy(filter = HistoryFilter.Tag(2), items = items.filter { 2L in it.tagIds }))
    }
    @Test fun multiSelectLight() = shot("organizer_multiselect_light", false) { HistoryContent(full.copy(selected = setOf(1L, 3L))) }
    @Test fun multiSelectDark() = shot("organizer_multiselect_dark", true) { HistoryContent(full.copy(selected = setOf(2L))) }
    @Test fun ocrQueuedDark() = shot("organizer_ocr_running_dark", true) { HistoryContent(full.copy(ocrQueued = setOf(3L))) }
    @Test fun tagEditLight() = shot("organizer_tag_edit_light", false) { TagEditDialog(tags[0], {}) { _, _ -> } }

    @Test fun vaultSetupLight() = shot("vault_setup_light", false) { VaultSetupContent(biometricsAvailable = true) }
    @Test fun vaultSetupDark() = shot("vault_setup_dark", true) { VaultSetupContent(biometricsAvailable = true) }
    @Test fun vaultLockLight() = shot("vault_lock_light", false) { VaultLockContent(biometrics = true) }
    @Test fun vaultLockDark() = shot("vault_lock_dark", true) { VaultLockContent(biometrics = true) }
    private val vaultItems = listOf(
        VaultItem("a", "RG e CPF.pdf", "application/pdf", 840_000, t),
        VaultItem("b", "Exame de sangue 2026.pdf", "application/pdf", 1_200_000, t - 86_400_000),
        VaultItem("c", "Extrato bancário.pdf", "application/pdf", 320_000, t - 172_800_000),
    )
    @Test fun vaultListLight() = shot("vault_list_light", false) { VaultListContent(vaultItems) }
    @Test fun vaultListDark() = shot("vault_list_dark", true) { VaultListContent(vaultItems) }
    @Test fun vaultEmptyLight() = shot("vault_empty_light", false) { VaultListContent(emptyList()) }
}
