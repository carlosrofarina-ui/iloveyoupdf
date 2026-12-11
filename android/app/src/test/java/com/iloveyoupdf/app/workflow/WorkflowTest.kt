package com.iloveyoupdf.app.workflow

import com.iloveyoupdf.app.api.ApiError
import com.iloveyoupdf.app.api.ApiResult
import com.iloveyoupdf.app.tools.ToolCatalog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.io.path.createTempDirectory

class WorkflowTest {
    private fun steps(vararg ids: String) = ids.map { WorkflowStep(it) }

    @Test fun eligibleToolsRunOnTheServer() {
        val ids = WorkflowRules.nextOptions(null).map { it.id }.toSet()
        assertTrue(ids.containsAll(listOf("ocr-pdf", "compress-pdf", "merge-pdf", "page-numbers", "pdf-to-word", "protect-pdf")))
        assertFalse("sign-pdf" in ids); assertFalse("compare-pdf" in ids); assertFalse("scan-to-pdf" in ids)
    }

    @Test fun afterAPdfOnlyPdfInputToolsAndNoMultiFileTools() {
        val after = WorkflowRules.nextOptions(ToolCatalog.byId("ocr-pdf")).map { it.id }
        assertTrue("compress-pdf" in after && "watermark" in after)
        assertFalse("merge-pdf" in after) // only as first step
        assertFalse("word-to-pdf" in after) // takes .docx
        assertEquals(listOf("word-to-pdf"), WorkflowRules.nextOptions(ToolCatalog.byId("pdf-to-word")).map { it.id }) // .docx goes back to PDF
    }

    @Test fun validateCatchesEmptyOrderAndMissingValues() {
        assertEquals(WorkflowRules.Problem.Empty, WorkflowRules.validate(emptyList()))
        assertNull(WorkflowRules.validate(steps("ocr-pdf", "compress-pdf")))
        assertEquals(WorkflowRules.Problem.Mismatch(1), WorkflowRules.validate(steps("pdf-to-word", "compress-pdf")))
        assertEquals(WorkflowRules.Problem.Mismatch(1), WorkflowRules.validate(steps("ocr-pdf", "merge-pdf")))
        assertEquals(WorkflowRules.Problem.NotAllowed(0), WorkflowRules.validate(steps("sign-pdf")))
        assertEquals(WorkflowRules.Problem.UnknownTool(0), WorkflowRules.validate(steps("nope")))
        assertEquals(WorkflowRules.Problem.MissingValue(1, "password"), WorkflowRules.validate(steps("ocr-pdf", "protect-pdf")))
        assertNull(WorkflowRules.validate(listOf(WorkflowStep("ocr-pdf"), WorkflowStep("protect-pdf", mapOf("password" to "x")))))
        assertEquals(WorkflowRules.Problem.MissingValue(0, "watermarkText"), WorkflowRules.validate(steps("watermark")))
    }

    @Test fun samplesAreValid() {
        WorkflowStore.SAMPLES.forEach { assertNull(it.name, WorkflowRules.validate(it.steps)) }
    }

    @Test fun serverFieldsAreAddedForDeviceTools() {
        val t = WorkflowRules.forServer(ToolCatalog.byId("compress-pdf")!!)
        assertEquals(listOf("optimizeLevel"), t.fields.map { it.name })
        assertEquals(ToolCatalog.byId("ocr-pdf"), WorkflowRules.forServer(ToolCatalog.byId("ocr-pdf")!!))
    }

    /** A fake server: each step writes "<input text>|<tool>" to a new file. */
    private fun fakeRunner(dir: File, calls: MutableList<String>, failAt: String? = null) = WorkflowRunner(dir) { tool, inputs, values, outDir ->
        calls += tool.id + ":" + inputs.size + values.entries.joinToString { "${it.key}=${it.value}" }.let { if (it.isEmpty()) "" else ":$it" }
        if (tool.id == failAt) ApiResult.Failure(ApiError.UPSTREAM)
        else {
            val out = File(outDir, "out.${tool.out}")
            out.writeText(inputs.joinToString("+") { it.readText() } + "|" + tool.id)
            ApiResult.Success(out, out.name, "application/pdf")
        }
    }

    private fun inputs(dir: File, vararg names: String) = names.map { File(dir, "$it.pdf").apply { writeText(it) } }

    @Test fun eachFileGoesThroughTheWholeChain() {
        val dir = createTempDirectory("wf").toFile(); val calls = mutableListOf<String>()
        val wf = Workflow("w", "OCR+comprimir", listOf(WorkflowStep("ocr-pdf"), WorkflowStep("compress-pdf", mapOf("optimizeLevel" to "8"))))
        val progress = mutableListOf<RunProgress>()
        val r = fakeRunner(dir, calls).run(wf, inputs(dir, "a", "b"), { progress += it }) as WorkflowResult.Done
        assertEquals(listOf("a|ocr-pdf|compress-pdf", "b|ocr-pdf|compress-pdf"), r.outputs.map { it.readText() })
        assertEquals(listOf("ocr-pdf:1", "compress-pdf:1:optimizeLevel=8", "ocr-pdf:1", "compress-pdf:1:optimizeLevel=8"), calls)
        assertEquals(RunProgress(1, 2, 1, 2), progress.last())
    }

    @Test fun mergeFirstRunsAllFilesTogether() {
        val dir = createTempDirectory("wf").toFile(); val calls = mutableListOf<String>()
        val wf = Workflow("w", "Juntar+numerar", steps("merge-pdf", "page-numbers"))
        val r = fakeRunner(dir, calls).run(wf, inputs(dir, "a", "b", "c")) as WorkflowResult.Done
        assertEquals(listOf("a+b+c|merge-pdf|page-numbers"), r.outputs.map { it.readText() })
        assertEquals("merge-pdf:3", calls[0])
    }

    @Test fun aFailingStepStopsAndSaysWhere() {
        val dir = createTempDirectory("wf").toFile(); val calls = mutableListOf<String>()
        val r = fakeRunner(dir, calls, failAt = "compress-pdf").run(Workflow("w", "x", steps("ocr-pdf", "compress-pdf", "pdf-to-pdfa")), inputs(dir, "a"))
        assertEquals(WorkflowResult.Failed(0, 1, ApiError.UPSTREAM), r)
        assertEquals(2, calls.size)
    }

    @Test fun storeSavesUpdatesAndDeletes() {
        val f = File(createTempDirectory("store").toFile(), "workflows.json")
        val store = WorkflowStore(f)
        val w = Workflow.new("A", steps("ocr-pdf"))
        store.save(w); store.save(w.copy(name = "B")); store.save(Workflow.new("C", steps("repair-pdf")))
        assertEquals(listOf("B", "C"), WorkflowStore(f).all().map { it.name })
        store.delete(w.id)
        assertEquals(listOf("C"), store.all().map { it.name })
    }
}
