package com.iloveyoupdf.app.workflow

import android.content.Context
import com.iloveyoupdf.app.api.ApiError
import com.iloveyoupdf.app.api.ApiResult
import com.iloveyoupdf.app.tools.Field
import com.iloveyoupdf.app.tools.Runner
import com.iloveyoupdf.app.tools.Tool
import com.iloveyoupdf.app.tools.ToolCatalog
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

/** One tool of a flow, with the options chosen for it. */
@Serializable
data class WorkflowStep(val toolId: String, val values: Map<String, String> = emptyMap())

/** A saved sequence of tools (same idea as the site's flows): run on one file or many. */
@Serializable
data class Workflow(val id: String, val name: String, val steps: List<WorkflowStep>) {
    companion object {
        fun new(name: String, steps: List<WorkflowStep> = emptyList()) = Workflow(UUID.randomUUID().toString(), name, steps)
    }
}

/** Which tools can go in a flow, and in what order. */
object WorkflowRules {
    /**
     * Tools that run on the server (the flow chains server calls, so it also runs from the offline
     * queue later). The device-only screens (scanner, visual signing, page picker, compare) need a
     * person in the loop and stay out.
     */
    private val SERVER_TOO = setOf("merge-pdf", "split-pdf", "compress-pdf", "protect-pdf", "unlock-pdf")
    private val EXCLUDED = setOf("compare-pdf", "sign-pdf", "scan-to-pdf", "remove-pages", "extract-pages", "pdf-to-markdown",
        "jpg-to-pdf", "compress-image", "resize-image", "convert-to-jpg")

    /** Options the site's server takes for tools the app runs on the device (so the app has no fields for them). */
    val EXTRA_FIELDS: Map<String, List<Field>> = mapOf(
        "compress-pdf" to listOf(Field.Select("optimizeLevel", listOf("2", "5", "8"), "5")),
        "protect-pdf" to listOf(Field.Input("password", Field.Kind.PASSWORD, required = true)),
        "unlock-pdf" to listOf(Field.Input("password", Field.Kind.PASSWORD, required = true)),
        "split-pdf" to listOf(Field.Input("pageNumbers", Field.Kind.TEXT, "1", required = true)),
    )

    fun eligible(tool: Tool): Boolean =
        tool.id !in EXCLUDED && (tool.runner == Runner.Server || tool.id in SERVER_TOO)

    /** The tool as the flow sends it: with the server's fields when the app has none. */
    fun forServer(tool: Tool): Tool = EXTRA_FIELDS[tool.id]?.let { tool.copy(fields = tool.fields + it) } ?: tool

    /** Extension the step after [tool] receives. */
    fun outputOf(tool: Tool): String = tool.out

    /**
     * Tools that may come after [previous] (null = first step): the previous output must be an
     * accepted input, and only the first step may take several files (e.g. merge).
     */
    fun nextOptions(previous: Tool?): List<Tool> = ToolCatalog.tools.filter { t ->
        eligible(t) && if (previous == null) true else t.min <= 1 && outputOf(previous) in t.extensions
    }

    sealed interface Problem {
        data object Empty : Problem
        data class UnknownTool(val index: Int) : Problem
        data class NotAllowed(val index: Int) : Problem
        /** Step [index] can't take what the previous step produces. */
        data class Mismatch(val index: Int) : Problem
        data class MissingValue(val index: Int, val field: String) : Problem
    }

    fun validate(steps: List<WorkflowStep>): Problem? {
        if (steps.isEmpty()) return Problem.Empty
        var prev: Tool? = null
        steps.forEachIndexed { i, step ->
            val t = ToolCatalog.byId(step.toolId) ?: return Problem.UnknownTool(i)
            if (!eligible(t)) return Problem.NotAllowed(i)
            if (prev != null && t !in nextOptions(prev)) return Problem.Mismatch(i)
            forServer(t).fields.forEach { f ->
                if (f is Field.Input && f.required && step.values[f.name].isNullOrBlank() && f.default.isBlank()) {
                    return Problem.MissingValue(i, f.name)
                }
            }
            prev = t
        }
        return null
    }

    /** First-step tool takes many files at once (merge): one run for all; otherwise one run per file. */
    fun runsTogether(steps: List<WorkflowStep>): Boolean =
        steps.firstOrNull()?.let { ToolCatalog.byId(it.toolId) }?.let { it.max > 1 } == true
}

/** Progress of a run, per input group. */
data class RunProgress(val group: Int, val groups: Int, val step: Int, val steps: Int)

sealed interface WorkflowResult {
    data class Done(val outputs: List<File>) : WorkflowResult
    data class Failed(val group: Int, val step: Int, val error: ApiError) : WorkflowResult
}

/**
 * Runs a flow. [runStep] does one tool call (the real one is ApiClient.run); injected so the
 * chaining is tested without a server.
 */
class WorkflowRunner(
    private val workDir: File,
    private val runStep: (tool: Tool, inputs: List<File>, values: Map<String, String>, outDir: File) -> ApiResult,
) {
    fun run(workflow: Workflow, inputs: List<File>, onProgress: (RunProgress) -> Unit = {}): WorkflowResult {
        if (WorkflowRules.validate(workflow.steps) != null) return WorkflowResult.Failed(0, 0, ApiError.BAD_REQUEST)
        val groups = if (WorkflowRules.runsTogether(workflow.steps)) listOf(inputs) else inputs.map { listOf(it) }
        val outputs = mutableListOf<File>()
        groups.forEachIndexed { g, group ->
            var current = group
            workflow.steps.forEachIndexed { s, step ->
                onProgress(RunProgress(g, groups.size, s, workflow.steps.size))
                val tool = WorkflowRules.forServer(ToolCatalog.byId(step.toolId)!!)
                val dir = File(workDir, "g$g-s$s").apply { mkdirs() }
                when (val r = runStep(tool, current, step.values, dir)) {
                    is ApiResult.Success -> current = listOf(r.file)
                    is ApiResult.Failure -> return WorkflowResult.Failed(g, s, r.error)
                }
            }
            outputs += current
        }
        return WorkflowResult.Done(outputs)
    }
}

/** Saved flows, as JSON in filesDir. Integration point for accounts/cloud: sync this list. */
class WorkflowStore(private val file: File) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    @Synchronized fun all(): List<Workflow> =
        runCatching { json.decodeFromString<List<Workflow>>(file.readText()) }.getOrDefault(emptyList())

    @Synchronized fun save(w: Workflow) {
        val list = all().toMutableList()
        val i = list.indexOfFirst { it.id == w.id }
        if (i >= 0) list[i] = w else list += w
        write(list)
    }

    @Synchronized fun delete(id: String) = write(all().filterNot { it.id == id })

    private fun write(list: List<Workflow>) {
        file.parentFile?.mkdirs()
        file.writeText(json.encodeToString(list))
    }

    companion object {
        fun of(context: Context) = WorkflowStore(File(context.filesDir, "workflows.json"))

        /** Ready-made flows offered when the list is empty. */
        val SAMPLES = listOf(
            Workflow("sample-ocr-compress", "OCR + comprimir", listOf(WorkflowStep("ocr-pdf"), WorkflowStep("compress-pdf"))),
            Workflow("sample-merge-numbers", "Juntar + numerar páginas", listOf(WorkflowStep("merge-pdf"), WorkflowStep("page-numbers"))),
            Workflow("sample-pdfa", "Reparar + PDF/A", listOf(WorkflowStep("repair-pdf"), WorkflowStep("pdf-to-pdfa"))),
        )
    }
}
