package com.iloveyoupdf.app.ui

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.sign.NormRect
import com.iloveyoupdf.app.sign.PdfPageBox
import com.iloveyoupdf.app.sign.SignatureBitmaps
import com.iloveyoupdf.app.ui.sign.PlacedSignature
import com.iloveyoupdf.app.ui.sign.SavedSignature
import com.iloveyoupdf.app.ui.sign.SignActions
import com.iloveyoupdf.app.ui.sign.SignContent
import com.iloveyoupdf.app.ui.sign.SignState
import com.iloveyoupdf.app.ui.sign.SignViewModel
import com.iloveyoupdf.app.ui.sign.SignatureCreator
import com.iloveyoupdf.app.ui.sign.SignatureTab
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Visual signing screens, light and dark (pt-BR), written to android/docs/screenshots. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class SignScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) { Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper)) { content() } }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    /** A rendered contract page. */
    private fun page(): Bitmap = Bitmap.createBitmap(1080, 1528, Bitmap.Config.ARGB_8888).apply {
        val c = Canvas(this); c.drawColor(android.graphics.Color.WHITE)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF1B2539.toInt() }
        c.drawRect(90f, 110f, 700f, 150f, p)
        p.color = 0xFFB0B6C2.toInt()
        for (i in 0 until 22) c.drawRect(90f, 220f + i * 46f, 990f - (i * 53) % 260, 236f + i * 46f, p)
        p.color = 0xFF1B2539.toInt(); c.drawRect(560f, 1340f, 990f, 1344f, p)
    }

    private val sig: Bitmap by lazy {
        val strokes = listOf(
            (0..40).map { t -> (20f + t * 9f) to (90f + 40f * kotlin.math.sin(t / 4.0).toFloat()) },
            (0..20).map { t -> (120f + t * 12f) to (130f - t * 2f) },
        )
        SignatureBitmaps.fromStrokes(strokes, 420, 200, 0xFF1B2539.toInt(), 9f)!!
    }

    private fun state(): SignState {
        val a4 = PdfPageBox(0f, 0f, 595f, 842f, 0)
        val saved = SavedSignature("a", "Carlos", sig)
        val box = SignViewModel.defaultBox(saved.aspect, 595f / 842f, 0.72f, 0.85f)
        return SignState(
            fileName = "contrato-locacao.pdf",
            pages = listOf(a4, a4),
            rendered = mapOf(0 to page().asImageBitmap(), 1 to page().asImageBitmap()),
            signatures = listOf(saved, SavedSignature("b", "Rubrica", sig)),
            selectedSignature = saved,
            placements = listOf(PlacedSignature(1, 0, saved, box), PlacedSignature(2, 0, saved, NormRect(0.08f, 0.04f, 0.15f, 0.04f))),
            selectedId = 1,
        )
    }

    private fun vaultFull() = state().let { st ->
        st.copy(selectedId = null, signatures = st.signatures + SavedSignature("c", "Visto", sig))
    }
    @Test fun vaultFullLight() = shot("sign_vault_full_light", false) { SignContent(vaultFull(), SignActions()) }
    @Test fun vaultFullDark() = shot("sign_vault_full_dark", true) { SignContent(vaultFull(), SignActions()) }
    @Test fun emptyLight() = shot("sign_empty_light", false) { SignContent(SignState(), SignActions()) }
    @Test fun emptyDark() = shot("sign_empty_dark", true) { SignContent(SignState(), SignActions()) }
    @Test fun placingLight() = shot("sign_placing_light", false) { SignContent(state(), SignActions()) }
    @Test fun placingDark() = shot("sign_placing_dark", true) { SignContent(state(), SignActions()) }
    @Test fun doneDark() = shot("sign_done_dark", true) { SignContent(state().copy(selectedId = null, result = File("contrato-locacao_assinado.pdf")), SignActions()) }
    @Test fun processingLight() = shot("sign_processing_light", false) { SignContent(state().copy(selectedId = null, busy = true), SignActions()) }
    @Test fun doneLight() = shot("sign_done_light", false) { SignContent(state().copy(selectedId = null, result = File("contrato-locacao_assinado.pdf")), SignActions()) }

    private val drawn = listOf((0..40).map { t -> Offset(80f + t * 18f, 330f + 80f * kotlin.math.sin(t / 4.0).toFloat()) })

    @Test fun drawLight() = shot("sign_create_draw_light", false) { SignatureCreator({}, { _, _ -> }, SignatureTab.DRAW, drawn) }
    @Test fun drawDark() = shot("sign_create_draw_dark", true) { SignatureCreator({}, { _, _ -> }, SignatureTab.DRAW, drawn) }
    @Test fun typeLight() = shot("sign_create_type_light", false) { SignatureCreator({}, { _, _ -> }, SignatureTab.TYPE, initialText = "Carlos Rofarina") }
    @Test fun imageDark() = shot("sign_create_image_dark", true) { SignatureCreator({}, { _, _ -> }, SignatureTab.IMAGE) }

    @Test fun signatureBitmaps() {
        assertNull(SignatureBitmaps.fromStrokes(emptyList(), 100, 100, 0, 5f))
        val typed = SignatureBitmaps.fromText("Ana", 0xFF000000.toInt())
        assertNotNull(typed)
        // a photo on white paper: background transparent, ink kept and trimmed
        val photo = Bitmap.createBitmap(300, 200, Bitmap.Config.ARGB_8888).apply {
            eraseColor(android.graphics.Color.WHITE)
            Canvas(this).drawRect(100f, 80f, 200f, 120f, Paint().apply { color = android.graphics.Color.BLACK })
        }
        val sigImg = SignatureBitmaps.fromImage(photo)!!
        assertTrue(sigImg.width in 100..115 && sigImg.height in 40..55)
        assertTrue(android.graphics.Color.alpha(sigImg.getPixel(sigImg.width / 2, sigImg.height / 2)) == 255)
    }
}
