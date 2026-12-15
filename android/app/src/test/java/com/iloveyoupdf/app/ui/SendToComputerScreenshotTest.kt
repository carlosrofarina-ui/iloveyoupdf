package com.iloveyoupdf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.relaysend.RelayTarget
import com.iloveyoupdf.app.relaysend.SendResult
import com.iloveyoupdf.app.ui.relaysend.PickedFile
import com.iloveyoupdf.app.ui.relaysend.SendActions
import com.iloveyoupdf.app.ui.relaysend.SendState
import com.iloveyoupdf.app.ui.relaysend.SendToComputerContent
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** "Enviar para o computador", light and dark (pt-BR), written to android/docs/screenshots. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class SendToComputerScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) { Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper)) { content() } }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    private val files = listOf(
        PickedFile(null, "contrato-assinado.pdf", "application/pdf", 1_480_000),
        PickedFile(null, "recibo.jpg", "image/jpeg", 312_000),
    )
    private val target = RelayTarget(listOf("https://iloveyoupdf.org"), "abcdefgh23")

    @Test fun emptyLight() = shot("send_pc_empty_light", false) { SendToComputerContent(SendState(), SendActions()) }
    @Test fun emptyDark() = shot("send_pc_empty_dark", true) { SendToComputerContent(SendState(), SendActions()) }
    @Test fun readyLight() = shot("send_pc_ready_light", false) { SendToComputerContent(SendState(files = files, target = target), SendActions()) }
    @Test fun readyDark() = shot("send_pc_ready_dark", true) { SendToComputerContent(SendState(files = files, target = target), SendActions()) }
    @Test fun sendingLight() = shot("send_pc_sending_light", false) {
        SendToComputerContent(SendState(files = files, target = target, sending = true, sentCount = 1), SendActions())
    }
    @Test fun sentDark() = shot("send_pc_sent_dark", true) { SendToComputerContent(SendState(target = target, result = SendResult.Sent(2)), SendActions()) }
    @Test fun badCodeLight() = shot("send_pc_bad_code_light", false) {
        SendToComputerContent(SendState(files = files, typed = "abc", badCode = true), SendActions())
    }
    @Test fun expiredDark() = shot("send_pc_expired_dark", true) {
        SendToComputerContent(SendState(files = files, target = target, result = SendResult.NotFound), SendActions())
    }
}
