package com.iloveyoupdf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.longClick
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.CompositionLocalProvider
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.ui.components.ShareCtaButton
import com.iloveyoupdf.app.ui.components.ShareCtaColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.pow

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class ShareCtaButtonTest {
    @get:Rule val compose = createComposeRule()

    @Test fun tapSharesAndLongPressRunsSecondary() {
        var taps = 0; var longs = 0
        compose.setContent { IlypTheme(false) { ShareCtaButton(onClick = { taps++ }, onLongClick = { longs++ }, onLongClickLabel = "Abrir outro PDF") } }
        val node = compose.onNodeWithContentDescription("Compartilhar")
        node.assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
            .assert(SemanticsMatcher.keyIsDefined(SemanticsActions.OnLongClick))
            .assertWidthIsAtLeast(48.dp).assertHeightIsAtLeast(48.dp)
        node.performClick(); compose.waitForIdle()
        assertEquals(1, taps)
        node.performTouchInput { longClick() }; compose.waitForIdle()
        assertEquals(1, longs)
    }

    @Test fun compactWidthKeepsLabelInSemantics() {
        compose.setContent { IlypTheme(false) { Box(Modifier.width(64.dp)) { ShareCtaButton(onClick = {}) } } }
        compose.onNodeWithContentDescription("Compartilhar").assertWidthIsAtLeast(48.dp)
    }

    @Test fun whiteTextMeetsAaOnGradient() {
        fun lum(c: androidx.compose.ui.graphics.Color): Double {
            fun ch(v: Float) = if (v <= 0.03928f) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
            return 0.2126 * ch(c.red) + 0.7152 * ch(c.green) + 0.0722 * ch(c.blue)
        }
        listOf(ShareCtaColors.Start, ShareCtaColors.End).forEach {
            val ratio = 1.05 / (lum(it) + 0.05)
            assertTrue("contrast $ratio", ratio >= 4.5)
        }
    }

    @Composable private fun Sample(dark: Boolean) {
        Box(Modifier.background(if (dark) Brand.Night else Brand.Paper).padding(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { ShareCtaButton(onClick = {}) }
                ShareCtaButton(onClick = {}, fill = true, label = "Compartilhar resultados")
                Box(Modifier.width(64.dp)) { ShareCtaButton(onClick = {}) }
            }
        }
    }

    private fun shot(name: String, dark: Boolean, rtl: Boolean = false) {
        compose.setContent {
            CompositionLocalProvider(LocalLayoutDirection provides if (rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                IlypTheme(dark) { Sample(dark) }
            }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    @Test fun shotLight() = shot("share_cta_light", false)
    @Test fun shotDark() = shot("share_cta_dark", true)
    @Test fun shotRtl() = shot("share_cta_rtl", false, rtl = true)
}
