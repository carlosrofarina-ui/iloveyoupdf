package com.iloveyoupdf.app.ui.workflow

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.api.ApiSettings
import com.iloveyoupdf.app.api.UploadFile
import com.iloveyoupdf.app.tools.ToolCatalog
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.FieldInput
import com.iloveyoupdf.app.ui.ResultFiles
import com.iloveyoupdf.app.ui.errorText
import com.iloveyoupdf.app.ui.toolIcon
import com.iloveyoupdf.app.ui.toolName
import com.iloveyoupdf.app.workflow.RunProgress
import com.iloveyoupdf.app.workflow.Workflow
import com.iloveyoupdf.app.workflow.WorkflowResult
import com.iloveyoupdf.app.workflow.WorkflowRules
import com.iloveyoupdf.app.workflow.WorkflowRunner
import com.iloveyoupdf.app.workflow.WorkflowStep
import com.iloveyoupdf.app.workflow.WorkflowStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/** What the flows screen shows. */
sealed interface FlowsMode {
    data object Overview : FlowsMode
    data class Edit(val workflow: Workflow) : FlowsMode
    data class Run(val workflow: Workflow) : FlowsMode
}

sealed interface FlowRunState {
    data object Idle : FlowRunState
    data class Running(val progress: RunProgress) : FlowRunState
    data class Done(val outputs: kotlin.collections.List<File>) : FlowRunState
    data class Failed(val result: WorkflowResult.Failed) : FlowRunState
}

@Composable
fun WorkflowsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val store = remember { WorkflowStore.of(context) }
    var flows by remember { mutableStateOf(store.all()) }
    var mode by remember { mutableStateOf<FlowsMode>(FlowsMode.Overview) }
    var runState by remember { mutableStateOf<FlowRunState>(FlowRunState.Idle) }
    val scope = rememberCoroutineScope()

    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        val wf = (mode as? FlowsMode.Run)?.workflow ?: return@rememberLauncherForActivityResult
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            runState = FlowRunState.Running(RunProgress(0, 1, 0, wf.steps.size))
            val result = withContext(Dispatchers.IO) { runFlow(context, wf, uris) { p -> runState = FlowRunState.Running(p) } }
            runState = when (result) {
                is WorkflowResult.Done -> FlowRunState.Done(result.outputs)
                is WorkflowResult.Failed -> FlowRunState.Failed(result)
            }
        }
    }

    when (val m = mode) {
        FlowsMode.Overview -> WorkflowListContent(
            flows, onBack = onBack,
            onNew = { mode = FlowsMode.Edit(Workflow.new("")) },
            onEdit = { mode = FlowsMode.Edit(it) },
            onRun = { runState = FlowRunState.Idle; mode = FlowsMode.Run(it) },
            onDelete = { store.delete(it.id); flows = store.all() },
            onUseSample = { store.save(it.copy(id = Workflow.new(it.name).id)); flows = store.all() },
        )
        is FlowsMode.Edit -> WorkflowEditorContent(
            m.workflow, onCancel = { mode = FlowsMode.Overview },
            onSave = { store.save(it); flows = store.all(); mode = FlowsMode.Overview },
        )
        is FlowsMode.Run -> WorkflowRunContent(
            m.workflow, runState, onBack = { mode = FlowsMode.Overview },
            onPick = {
                val first = ToolCatalog.byId(m.workflow.steps.first().toolId)
                pick.launch((first?.mimes ?: listOf("application/pdf")).toTypedArray())
            },
            onShare = { files -> ResultFiles.shareAll(context, files, "*/*") },
        )
    }
}

/** Copies the picked files and runs [wf] against the server. Blocking. */
private fun runFlow(context: Context, wf: Workflow, uris: List<Uri>, onProgress: (RunProgress) -> Unit): WorkflowResult {
    val work = File(context.cacheDir, "flows/${System.currentTimeMillis()}").apply { mkdirs() }
    val inputs = uris.mapIndexed { i, uri ->
        val up = ResultFiles.upload(context, uri)
        File(work, "in$i-" + up.name.replace('/', '_')).also { f -> up.open().use { input -> f.outputStream().use { input.copyTo(it) } } }
    }
    val client = ApiSettings.client(context)
    return WorkflowRunner(work) { tool, files, values, outDir ->
        val uploads = files.map { f -> UploadFile(f.name, mimeOf(f.name), f.length()) { f.inputStream() } }
        runCatching { client.run(tool, uploads, values, outDir) }
            .getOrElse { com.iloveyoupdf.app.api.ApiResult.Failure(com.iloveyoupdf.app.api.ApiError.NETWORK) }
    }.run(wf, inputs, onProgress)
}

private fun mimeOf(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
    "pdf" -> "application/pdf"
    "jpg", "jpeg" -> "image/jpeg"
    "png" -> "image/png"
    "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    "zip" -> "application/zip"
    "txt" -> "text/plain"
    else -> "application/octet-stream"
}

@Composable
private fun Header(title: String, onBack: () -> Unit, action: @Composable () -> Unit = {}) {
    val scheme = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_flow_back), tint = scheme.onBackground) }
        Text(title, style = MaterialTheme.typography.titleLarge, color = scheme.onBackground, modifier = Modifier.weight(1f))
        action()
    }
}

/** The steps as chips joined by arrows. */
@Composable
private fun StepChain(steps: kotlin.collections.List<WorkflowStep>) {
    val scheme = MaterialTheme.colorScheme
    Row(Modifier.horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically) {
        steps.forEachIndexed { i, s ->
            if (i > 0) Icon(Icons.AutoMirrored.Rounded.ArrowForward, null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(16.dp).padding(horizontal = 2.dp))
            val tool = ToolCatalog.byId(s.toolId)
            Row(
                Modifier.clip(RoundedCornerShape(10.dp)).background(scheme.primaryContainer).padding(horizontal = 8.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(toolIcon(s.toolId), null, tint = scheme.primary, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(4.dp))
                Text(tool?.let { toolName(it) } ?: s.toolId, style = MaterialTheme.typography.labelMedium, color = scheme.onPrimaryContainer)
            }
        }
    }
}

@Composable
fun WorkflowListContent(
    flows: kotlin.collections.List<Workflow>,
    onBack: () -> Unit = {},
    onNew: () -> Unit = {},
    onEdit: (Workflow) -> Unit = {},
    onRun: (Workflow) -> Unit = {},
    onDelete: (Workflow) -> Unit = {},
    onUseSample: (Workflow) -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        Header(stringResource(R.string.ilyp_flow_title), onBack) {
            IconButton(onClick = onNew) { Icon(Icons.Rounded.Add, stringResource(R.string.ilyp_flow_new), tint = scheme.primary) }
        }
        LazyColumn(contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Text(stringResource(R.string.ilyp_flow_intro), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
            }
            items(flows, key = { it.id }) { wf ->
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(scheme.surface)
                        .border(1.dp, scheme.outlineVariant, RoundedCornerShape(20.dp)).padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(wf.name, style = MaterialTheme.typography.titleSmall, color = scheme.onSurface)
                    StepChain(wf.steps)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Button(onClick = { onRun(wf) }, shape = RoundedCornerShape(14.dp)) {
                            Icon(Icons.Rounded.PlayArrow, null); Spacer(Modifier.width(6.dp)); Text(stringResource(R.string.ilyp_flow_run))
                        }
                        Spacer(Modifier.weight(1f))
                        IconButton(onClick = { onEdit(wf) }) { Icon(Icons.Rounded.Edit, stringResource(R.string.ilyp_flow_edit), tint = scheme.onSurfaceVariant) }
                        IconButton(onClick = { onDelete(wf) }) { Icon(Icons.Rounded.Delete, stringResource(R.string.ilyp_flow_delete), tint = Brand.Red) }
                    }
                }
            }
            if (flows.isEmpty()) {
                item { Text(stringResource(R.string.ilyp_flow_samples), style = MaterialTheme.typography.titleMedium, color = scheme.onBackground) }
                items(WorkflowStore.SAMPLES, key = { it.id }) { wf ->
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Brand.gradient).padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(wf.name, style = MaterialTheme.typography.titleSmall, color = Color.White)
                        Text(wf.steps.size.toString() + " · " + stringResource(R.string.ilyp_flow_steps), style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.9f))
                        OutlinedButton(onClick = { onUseSample(wf) }, shape = RoundedCornerShape(14.dp)) {
                            Text(stringResource(R.string.ilyp_flow_use), color = Color.White)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun WorkflowEditorContent(initial: Workflow, onCancel: () -> Unit = {}, onSave: (Workflow) -> Unit = {}) {
    val scheme = MaterialTheme.colorScheme
    var name by remember { mutableStateOf(initial.name) }
    var steps by remember { mutableStateOf(initial.steps) }
    // the values of each step, edited in place by FieldInput
    val values = remember { initial.steps.map { mutableStateMapOf<String, String>().apply { putAll(it.values) } }.toMutableList() }
    var adding by remember { mutableStateOf(false) }
    val current = steps.mapIndexed { i, s -> s.copy(values = values.getOrNull(i)?.toMap() ?: s.values) }
    val problem = WorkflowRules.validate(current)

    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        Header(stringResource(if (initial.steps.isEmpty()) R.string.ilyp_flow_new else R.string.ilyp_flow_edit), onCancel)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            OutlinedTextField(name, { name = it }, singleLine = true, label = { Text(stringResource(R.string.ilyp_flow_name)) }, modifier = Modifier.fillMaxWidth())
            steps.forEachIndexed { i, s ->
                val tool = ToolCatalog.byId(s.toolId) ?: return@forEachIndexed
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(scheme.surface)
                        .border(1.dp, if (problem.indexOrNull() == i) Brand.Red else scheme.outlineVariant, RoundedCornerShape(18.dp)).padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(28.dp).clip(RoundedCornerShape(9.dp)).background(Brand.gradient), contentAlignment = Alignment.Center) {
                            Text("${i + 1}", color = Color.White, style = MaterialTheme.typography.labelMedium)
                        }
                        Spacer(Modifier.width(10.dp))
                        Text(toolName(tool), style = MaterialTheme.typography.titleSmall, color = scheme.onSurface, modifier = Modifier.weight(1f))
                        if (i > 0) IconButton(onClick = {
                            steps = steps.toMutableList().apply { add(i - 1, removeAt(i)) }
                            values.add(i - 1, values.removeAt(i))
                        }) { Icon(Icons.Rounded.ArrowUpward, stringResource(R.string.ilyp_flow_up)) }
                        IconButton(onClick = { steps = steps.toMutableList().apply { removeAt(i) }; values.removeAt(i) }) {
                            Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_flow_remove))
                        }
                    }
                    WorkflowRules.forServer(tool).fields.forEach { f -> FieldInput(f, values[i], enabled = true) }
                }
            }
            Box {
                OutlinedButton(onClick = { adding = true }, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Rounded.Add, null); Spacer(Modifier.width(6.dp)); Text(stringResource(R.string.ilyp_flow_add_step))
                }
                DropdownMenu(adding, { adding = false }) {
                    val last = steps.lastOrNull()?.let { ToolCatalog.byId(it.toolId) }
                    WorkflowRules.nextOptions(last).forEach { t ->
                        DropdownMenuItem(
                            text = { Text(toolName(t)) },
                            leadingIcon = { Icon(toolIcon(t.id), null) },
                            onClick = { steps = steps + WorkflowStep(t.id); values.add(mutableStateMapOf()); adding = false },
                        )
                    }
                }
            }
            problem?.let { Text(problemText(it), color = scheme.error, style = MaterialTheme.typography.bodySmall) }
        }
        Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            TextButton(onClick = onCancel, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.ilyp_flow_cancel)) }
            Button(
                onClick = { onSave(initial.copy(name = name.trim(), steps = current)) },
                enabled = problem == null && name.isNotBlank(), modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp),
            ) { Text(stringResource(R.string.ilyp_flow_save)) }
        }
    }
}

private fun WorkflowRules.Problem?.indexOrNull(): Int? = when (this) {
    is WorkflowRules.Problem.UnknownTool -> index
    is WorkflowRules.Problem.NotAllowed -> index
    is WorkflowRules.Problem.Mismatch -> index
    is WorkflowRules.Problem.MissingValue -> index
    else -> null
}

@Composable
private fun problemText(p: WorkflowRules.Problem): String = when (p) {
    WorkflowRules.Problem.Empty -> stringResource(R.string.ilyp_flow_err_empty)
    is WorkflowRules.Problem.MissingValue -> stringResource(R.string.ilyp_flow_err_missing, p.index + 1)
    else -> stringResource(R.string.ilyp_flow_err_order, (p.indexOrNull() ?: 0) + 1)
}

@Composable
fun WorkflowRunContent(
    workflow: Workflow,
    state: FlowRunState,
    onBack: () -> Unit = {},
    onPick: () -> Unit = {},
    onShare: (kotlin.collections.List<File>) -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    val together = WorkflowRules.runsTogether(workflow.steps)
    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        Header(workflow.name, onBack)
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            StepChain(workflow.steps)
            Text(
                stringResource(if (together) R.string.ilyp_flow_together else R.string.ilyp_flow_each),
                style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant,
            )
            when (state) {
                FlowRunState.Idle -> Button(onClick = onPick, modifier = Modifier.fillMaxWidth().height(54.dp), shape = RoundedCornerShape(16.dp)) {
                    Icon(Icons.Rounded.PlayArrow, null); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.ilyp_flow_pick_run))
                }
                is FlowRunState.Running -> {
                    val p = state.progress
                    val tool = workflow.steps.getOrNull(p.step)?.let { ToolCatalog.byId(it.toolId) }
                    Text(
                        stringResource(R.string.ilyp_flow_progress, p.group + 1, p.groups, p.step + 1, p.steps) + (tool?.let { " · " + toolName(it) } ?: ""),
                        style = MaterialTheme.typography.bodyMedium, color = scheme.onBackground,
                    )
                    val total = (p.groups * p.steps).coerceAtLeast(1)
                    LinearProgressIndicator(progress = { (p.group * p.steps + p.step).toFloat() / total }, modifier = Modifier.fillMaxWidth())
                }
                is FlowRunState.Done -> {
                    Text(stringResource(R.string.ilyp_flow_done, state.outputs.size), style = MaterialTheme.typography.titleMedium, color = scheme.onBackground)
                    state.outputs.forEach { Text(it.name, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant) }
                    Button(onClick = { onShare(state.outputs) }, modifier = Modifier.fillMaxWidth().height(54.dp), shape = RoundedCornerShape(16.dp)) {
                        Icon(Icons.Rounded.Share, null); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.ilyp_flow_share))
                    }
                    OutlinedButton(onClick = onPick, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) { Text(stringResource(R.string.ilyp_flow_again)) }
                }
                is FlowRunState.Failed -> {
                    Text(
                        stringResource(R.string.ilyp_flow_failed, state.result.step + 1) + " " + errorText(state.result.error),
                        color = scheme.error, style = MaterialTheme.typography.bodyMedium,
                    )
                    OutlinedButton(onClick = onPick, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) { Text(stringResource(R.string.ilyp_flow_again)) }
                }
            }
        }
    }
}
