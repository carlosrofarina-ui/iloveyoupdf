package com.iloveyoupdf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.iloveyoupdf.app.ui.workflow.FlowRunState
import com.iloveyoupdf.app.ui.workflow.WorkflowEditorContent
import com.iloveyoupdf.app.ui.workflow.WorkflowListContent
import com.iloveyoupdf.app.ui.workflow.WorkflowRunContent
import com.iloveyoupdf.app.workflow.RunProgress
import com.iloveyoupdf.app.workflow.Workflow
import com.iloveyoupdf.app.workflow.WorkflowStep
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Flows (chained tools), light and dark (pt-BR). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
class WorkflowScreenshotTest {
    @get:Rule val compose = createComposeRule()

    private fun shot(name: String, dark: Boolean, content: @Composable () -> Unit) {
        compose.setContent {
            IlypTheme(dark) { Box(Modifier.fillMaxSize().background(if (dark) Brand.Night else Brand.Paper)) { content() } }
        }
        val dir = File(System.getProperty("roborazzi.output.dir") ?: "build/screenshots").apply { mkdirs() }
        compose.onRoot().captureRoboImage(File(dir, "$name.png").absolutePath)
    }

    private val flow = Workflow("1", "Contratos: OCR, numerar e proteger", listOf(
        WorkflowStep("ocr-pdf"), WorkflowStep("page-numbers"), WorkflowStep("protect-pdf", mapOf("password" to "segredo")),
    ))

    @Test fun emptyLight() = shot("flows_empty_light", false) { WorkflowListContent(emptyList()) }
    @Test fun listDark() = shot("flows_list_dark", true) { WorkflowListContent(listOf(flow, Workflow("2", "Juntar + PDF/A", listOf(WorkflowStep("merge-pdf"), WorkflowStep("pdf-to-pdfa"))))) }
    @Test fun editorLight() = shot("flows_editor_light", false) { WorkflowEditorContent(flow) }
    @Test fun runningDark() = shot("flows_running_dark", true) { WorkflowRunContent(flow, FlowRunState.Running(RunProgress(1, 3, 2, 3))) }
    @Test fun doneLight() = shot("flows_done_light", false) {
        WorkflowRunContent(flow, FlowRunState.Done(listOf(File("contrato-1.pdf"), File("contrato-2.pdf"))))
    }
}
