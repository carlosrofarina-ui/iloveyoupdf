package com.iloveyoupdf.app.ui

import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.InsertDriveFile
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.api.ApiError
import com.iloveyoupdf.app.api.ApiResult
import com.iloveyoupdf.app.api.ApiSettings
import com.iloveyoupdf.app.api.UploadFile
import com.iloveyoupdf.app.api.ValidationException
import com.iloveyoupdf.app.tools.Field
import com.iloveyoupdf.app.tools.Runner
import com.iloveyoupdf.app.tools.TextDiff
import com.iloveyoupdf.app.tools.Tool
import com.iloveyoupdf.app.tools.ToolCatalog
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File

/** What the screen shows. Public for screenshot tests. */
sealed interface RunState {
    data object Idle : RunState
    data class Uploading(val percent: Int) : RunState
    data object Processing : RunState
    data class Done(val file: File, val name: String, val mime: String) : RunState
    data class Compared(val lines: List<TextDiff.Line>) : RunState
    data class Failed(val error: ApiError) : RunState
}

data class PickedFile(val name: String, val size: Long, val uri: Uri?)

/** A server tool: pick files, set the site's options, upload, then save/share the result. */
@Composable
fun RemoteToolScreen(tool: Tool, onBack: () -> Unit, initial: List<Uri> = emptyList()) {
    val context = LocalContext.current
    val res = androidx.compose.ui.platform.LocalResources.current
    val scope = rememberCoroutineScope()
    // files shared from another app (Share sheet) come in already picked
    var files by remember {
        mutableStateOf(initial.take(tool.max).map { uri -> ResultFiles.upload(context, uri).let { PickedFile(it.name, it.size, uri) } })
    }
    val values = remember { mutableStateMapOf<String, String>() }
    var state by remember { mutableStateOf<RunState>(RunState.Idle) }
    var strokes by remember { mutableStateOf(listOf<List<Offset>>()) }
    var padSize by remember { mutableStateOf(IntSizeHolder(0, 0)) }
    var savedMsg by remember { mutableStateOf<String?>(null) }
    val client = remember { ApiSettings.client(context) }
    val online = com.iloveyoupdf.app.offline.rememberOnline()
    var queued by remember { mutableStateOf(false) }

    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        val added = uris.map { uri ->
            val up = ResultFiles.upload(context, uri)
            PickedFile(up.name, up.size, uri)
        }
        files = (files + added).take(tool.max)
        state = RunState.Idle
    }
    val done = state as? RunState.Done
    val saveAs = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(done?.mime ?: "application/octet-stream")) { uri ->
        val d = state as? RunState.Done ?: return@rememberLauncherForActivityResult
        if (uri != null) {
            ResultFiles.copyTo(context, d.file, uri)
            savedMsg = res.getString(R.string.ilyp_ui_api_saved)
        }
    }

    fun start() {
        val uploads = files.mapNotNull { f -> f.uri?.let { ResultFiles.upload(context, it) } }
        val outDir = ResultFiles.resultsDir(context)
        val signature: UploadFile? = if (tool.runner == Runner.Sign) {
            if (strokes.isEmpty()) { state = RunState.Failed(ApiError.MISSING_FIELD); return }
            signaturePng(strokes, padSize).let { bytes -> UploadFile("signature.png", "image/png", bytes.size.toLong()) { bytes.inputStream() } }
        } else null
        state = RunState.Uploading(0)
        savedMsg = null
        scope.launch {
            state = withContext(Dispatchers.IO) {
                try {
                    if (tool.runner == Runner.Compare) {
                        val extract = ToolCatalog.byId("extract-text")!!
                        val texts = uploads.mapIndexed { i, up ->
                            when (val r = client.run(extract, listOf(up), emptyMap(), File(outDir, "cmp$i"))) {
                                is ApiResult.Success -> r.file.readText()
                                is ApiResult.Failure -> return@withContext RunState.Failed(r.error)
                            }
                        }
                        RunState.Compared(TextDiff.diff(texts[0], texts[1]))
                    } else {
                        val r = client.run(tool, uploads, values.toMap(), outDir, signature) { sent, total ->
                            val pct = if (total > 0) (sent * 100 / total).toInt() else 0
                            state = if (pct >= 100) RunState.Processing else RunState.Uploading(pct)
                        }
                        when (r) {
                            is ApiResult.Success -> RunState.Done(r.file, r.fileName, r.mime)
                            is ApiResult.Failure -> RunState.Failed(r.error)
                        }
                    }
                } catch (e: ValidationException) {
                    RunState.Failed(e.error)
                }
            }
        }
    }

    RemoteToolContent(
        tool = tool,
        files = files,
        values = values,
        state = state,
        savedMsg = savedMsg,
        onBack = onBack,
        onPick = { pick.launch(tool.mimes.toTypedArray()) },
        onRemove = { f -> files = files - f },
        onMoveUp = { i -> if (i > 0) files = files.toMutableList().apply { add(i - 1, removeAt(i)) } },
        onRun = ::start,
        online = online,
        queued = queued,
        onQueue = {
            // no connection: copy the inputs into the app and run when it's back (WorkManager)
            val uris = files.mapNotNull { it.uri }
            runCatching { com.iloveyoupdf.app.offline.QueuedToolWorker.enqueue(context, tool.id, uris, values.toMap()) }
                .onSuccess { queued = true; files = emptyList() }
                .onFailure { state = RunState.Failed(ApiError.NO_FILE) }
        },
        onCancel = { client.cancel() },
        onSaveAs = { (state as? RunState.Done)?.let { saveAs.launch(it.name) } },
        onSaveDownloads = {
            (state as? RunState.Done)?.let {
                savedMsg = if (ResultFiles.saveToDownloads(context, it.file, it.mime) != null)
                    res.getString(R.string.ilyp_ui_saved_downloads) else res.getString(R.string.ilyp_error_upstream)
            }
        },
        onShare = { (state as? RunState.Done)?.let { ResultFiles.share(context, it.file, it.mime) } },
        onOpen = { (state as? RunState.Done)?.let { ResultFiles.open(context, it.file, it.mime) } },
        onReset = { files = emptyList(); state = RunState.Idle; strokes = emptyList(); savedMsg = null; queued = false },
        signature = if (tool.runner == Runner.Sign) ({
            SignaturePad(strokes, onChange = { strokes = it }, onSize = { w, h -> padSize = IntSizeHolder(w, h) })
        }) else null,
    )
}

data class IntSizeHolder(val w: Int, val h: Int)

/** Stateless body, used by the screen and by screenshot tests. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RemoteToolContent(
    tool: Tool,
    files: List<PickedFile>,
    values: MutableMap<String, String>,
    state: RunState,
    savedMsg: String? = null,
    onBack: () -> Unit = {},
    onPick: () -> Unit = {},
    onRemove: (PickedFile) -> Unit = {},
    onMoveUp: (Int) -> Unit = {},
    onRun: () -> Unit = {},
    onCancel: () -> Unit = {},
    onSaveAs: () -> Unit = {},
    onSaveDownloads: () -> Unit = {},
    onShare: () -> Unit = {},
    onOpen: () -> Unit = {},
    onReset: () -> Unit = {},
    signature: (@Composable () -> Unit)? = null,
    online: Boolean = true,
    queued: Boolean = false,
    onQueue: () -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    // the signature tool sends a drawing made on screen, which isn't kept for later: no queue
    val canQueue = tool.runner != Runner.Sign && tool.runner != Runner.Compare
    val busy = state is RunState.Uploading || state == RunState.Processing
    Scaffold(
        containerColor = scheme.background,
        topBar = {
            TopAppBar(
                title = { Text(toolName(tool), style = MaterialTheme.typography.titleLarge) },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_ui_back)) }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = scheme.background),
            )
        },
    ) { pad ->
        Column(
            Modifier.padding(pad).fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp).padding(bottom = 40.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(toolDesc(tool), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
            if (!online) OfflineBanner(if (canQueue) R.string.ilyp_offline_tool else R.string.ilyp_offline_tool_noqueue)
            if (queued) QueuedBanner()

            when (state) {
                is RunState.Done -> DonePanel(state, savedMsg, onSaveAs, onSaveDownloads, onShare, onOpen, onReset)
                is RunState.Compared -> ComparePanel(state.lines, onReset)
                else -> {
                    // Drop zone
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(scheme.primaryContainer.copy(alpha = 0.55f))
                            .border(1.5.dp, scheme.primary.copy(alpha = 0.35f), RoundedCornerShape(22.dp)).padding(22.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Icon(toolIcon(tool.id), null, tint = scheme.primary, modifier = Modifier.size(40.dp))
                        Spacer(Modifier.height(12.dp))
                        Button(onClick = onPick, enabled = !busy && files.size < tool.max, shape = RoundedCornerShape(14.dp)) {
                            Text(stringResource(if (tool.max > 1) R.string.ilyp_ui_choose_many else R.string.ilyp_ui_choose_one))
                        }
                    }
                    if (files.isNotEmpty()) {
                        Text(stringResource(R.string.ilyp_ui_files).uppercase(), style = MaterialTheme.typography.labelMedium, color = scheme.onSurfaceVariant)
                        files.forEachIndexed { i, f ->
                            Row(
                                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(scheme.surface)
                                    .border(1.dp, scheme.outlineVariant, RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(Icons.Rounded.InsertDriveFile, null, tint = scheme.primary)
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(f.name, style = MaterialTheme.typography.bodyMedium, maxLines = 1)
                                    if (f.size >= 0) Text(humanSize(f.size), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
                                }
                                if (tool.max > 1 && i > 0) IconButton(onClick = { onMoveUp(i) }, enabled = !busy) {
                                    Icon(Icons.Rounded.ArrowUpward, stringResource(R.string.ilyp_ui_move_up))
                                }
                                IconButton(onClick = { onRemove(f) }, enabled = !busy) {
                                    Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_ui_remove))
                                }
                            }
                        }
                    }
                    if (tool.fields.isNotEmpty() && !(tool.id == "eml-to-pdf" && files.singleOrNull()?.name?.endsWith(".msg", ignoreCase = true) == true)) {
                        Text(stringResource(R.string.ilyp_ui_options).uppercase(), style = MaterialTheme.typography.labelMedium, color = scheme.onSurfaceVariant)
                        tool.fields.forEach { FieldInput(it, values, enabled = !busy) }
                    }
                    if (signature != null) {
                        Text(stringResource(R.string.ilyp_ui_sign_title).uppercase(), style = MaterialTheme.typography.labelMedium, color = scheme.onSurfaceVariant)
                        signature()
                    }
                    when (state) {
                        is RunState.Uploading -> Progress(stringResource(R.string.ilyp_ui_uploading, state.percent), state.percent / 100f, onCancel)
                        RunState.Processing -> Progress(stringResource(R.string.ilyp_ui_processing), null, onCancel)
                        is RunState.Failed -> Text(
                            if (state.error == ApiError.MISSING_FIELD && signature != null) stringResource(R.string.ilyp_ui_sign_empty) else errorText(state.error),
                            color = scheme.error, style = MaterialTheme.typography.bodyMedium,
                        )
                        else -> {}
                    }
                    val enough = files.size >= tool.min
                    if (!enough && files.isNotEmpty()) {
                        Text(stringResource(R.string.ilyp_ui_need_more, tool.min), color = scheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                    }
                    val offlineQueue = !online && canQueue
                    Button(
                        onClick = if (offlineQueue) onQueue else onRun, enabled = enough && !busy && (online || canQueue),
                        modifier = Modifier.fillMaxWidth().height(54.dp), shape = RoundedCornerShape(16.dp),
                    ) {
                        Icon(if (offlineQueue) Icons.Rounded.Schedule else Icons.Rounded.CloudUpload, null)
                        Spacer(Modifier.width(10.dp))
                        Text(if (offlineQueue) stringResource(R.string.ilyp_offline_queue) else toolName(tool), style = MaterialTheme.typography.titleSmall)
                    }
                    Text(stringResource(R.string.ilyp_ui_remote_note), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
private fun Progress(label: String, fraction: Float?, onCancel: () -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        com.iloveyoupdf.app.ui.motion.SheetProcessing(null, Modifier.fillMaxWidth(), size = 64.dp)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            TextButton(onClick = onCancel) { Text(stringResource(R.string.ilyp_ui_cancel)) }
        }
        if (fraction != null) LinearProgressIndicator(progress = { fraction }, modifier = Modifier.fillMaxWidth())
        else LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun FieldInput(field: Field, values: MutableMap<String, String>, enabled: Boolean) {
    when (field) {
        is Field.Select -> {
            val current = values[field.name] ?: field.default
            Column {
                Text(fieldLabel(field.name), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(6.dp))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    field.choices.forEach { c ->
                        FilterChip(
                            selected = c == current, enabled = enabled,
                            onClick = { values[field.name] = c },
                            label = { Text(choiceLabel(field.name, c)) },
                        )
                    }
                }
            }
        }
        is Field.Input -> {
            val hint = msgRes(fieldHintKey(field.name))
            OutlinedTextField(
                value = values[field.name] ?: field.default,
                onValueChange = { values[field.name] = it },
                enabled = enabled,
                label = { Text(fieldLabel(field.name) + if (field.required) " *" else "") },
                supportingText = hint?.let { { Text(stringResource(it)) } },
                singleLine = field.name != "listOfText",
                minLines = if (field.name == "listOfText") 3 else 1,
                visualTransformation = if (field.kind == Field.Kind.PASSWORD) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
                keyboardOptions = KeyboardOptions(keyboardType = when (field.kind) {
                    Field.Kind.NUMBER -> KeyboardType.Number
                    Field.Kind.PASSWORD -> KeyboardType.Password
                    Field.Kind.TEXT -> KeyboardType.Text
                }),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun DonePanel(
    d: RunState.Done, savedMsg: String?,
    onSaveAs: () -> Unit, onSaveDownloads: () -> Unit, onShare: () -> Unit, onOpen: () -> Unit, onReset: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, RoundedCornerShape(22.dp)).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            com.iloveyoupdf.app.ui.motion.DoneCheck(size = 36.dp)
            Spacer(Modifier.width(10.dp))
            Column {
                Text(stringResource(R.string.ilyp_ui_done), style = MaterialTheme.typography.titleSmall)
                Text("${d.name} · ${humanSize(d.file.length())}", style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
            }
        }
        Button(onClick = onSaveDownloads, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) { Text(stringResource(R.string.ilyp_ui_save_downloads)) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = onSaveAs, modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp)) { Text(stringResource(R.string.ilyp_ui_save_as)) }
            com.iloveyoupdf.app.ui.components.ShareCtaButton(onClick = onShare, modifier = Modifier.weight(1f), fill = true)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = onOpen) { Text(stringResource(R.string.ilyp_ui_open)) }
            if (d.mime == "application/pdf") {
                val context = androidx.compose.ui.platform.LocalContext.current
                TextButton(onClick = { ResultFiles.print(context, d.file) }) { Text(stringResource(R.string.ilyp_ui_print)) }
            }
            TextButton(onClick = onReset) { Text(stringResource(R.string.ilyp_ui_again)) }
        }
        if (savedMsg != null) Text(savedMsg, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
    }
}

@Composable
private fun ComparePanel(lines: List<TextDiff.Line>, onReset: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val changed = lines.filter { it.kind != TextDiff.Kind.SAME }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (changed.isEmpty()) Text(stringResource(R.string.ilyp_ui_compare_same), style = MaterialTheme.typography.bodyMedium)
        else Text(stringResource(R.string.ilyp_ui_compare_legend), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        lines.take(2000).forEach { l ->
            val (bg, prefix) = when (l.kind) {
                TextDiff.Kind.ADDED -> Color(0x331B9E5A) to "+ "
                TextDiff.Kind.REMOVED -> Color(0x33FF2D46) to "− "
                TextDiff.Kind.SAME -> Color.Transparent to "  "
            }
            Text(prefix + l.text, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.fillMaxWidth().background(bg).padding(horizontal = 6.dp, vertical = 2.dp))
        }
        TextButton(onClick = onReset) { Text(stringResource(R.string.ilyp_ui_again)) }
    }
}

@Composable
fun SignaturePad(strokes: List<List<Offset>>, onChange: (List<List<Offset>>) -> Unit, onSize: (Int, Int) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    var current by remember { mutableStateOf(listOf<Offset>()) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Canvas(
            Modifier.fillMaxWidth().height(170.dp).clip(RoundedCornerShape(18.dp)).background(Color.White)
                .border(1.dp, scheme.outline, RoundedCornerShape(18.dp))
                .pointerInput(Unit) {
                    detectDragGestures(
                        onDragStart = { current = listOf(it) },
                        onDrag = { change, _ -> current = current + change.position },
                        onDragEnd = { onChange(strokes + listOf(current)); current = emptyList() },
                    )
                },
        ) {
            onSize(size.width.toInt(), size.height.toInt())
            for (s in strokes + listOf(current)) {
                if (s.size < 2) continue
                val p = Path().apply { moveTo(s[0].x, s[0].y); s.drop(1).forEach { lineTo(it.x, it.y) } }
                drawPath(p, Color(0xFF1B2539), style = Stroke(width = 5f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.ilyp_ui_sign_hint), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, modifier = Modifier.weight(1f))
            TextButton(onClick = { onChange(emptyList()) }) { Text(stringResource(R.string.ilyp_ui_sign_clear)) }
        }
    }
}

/** Renders the strokes to a transparent PNG, cropped to the ink. */
private fun signaturePng(strokes: List<List<Offset>>, size: IntSizeHolder): ByteArray {
    val w = size.w.coerceAtLeast(1); val h = size.h.coerceAtLeast(1)
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val c = android.graphics.Canvas(bmp)
    val paint = android.graphics.Paint().apply {
        color = android.graphics.Color.rgb(0x1B, 0x25, 0x39); strokeWidth = 5f; style = android.graphics.Paint.Style.STROKE
        strokeCap = android.graphics.Paint.Cap.ROUND; strokeJoin = android.graphics.Paint.Join.ROUND; isAntiAlias = true
    }
    for (s in strokes) {
        val p = android.graphics.Path()
        s.forEachIndexed { i, o -> if (i == 0) p.moveTo(o.x, o.y) else p.lineTo(o.x, o.y) }
        c.drawPath(p, paint)
    }
    val all = strokes.flatten()
    val l = (all.minOf { it.x } - 8).toInt().coerceIn(0, w - 1); val t = (all.minOf { it.y } - 8).toInt().coerceIn(0, h - 1)
    val r = (all.maxOf { it.x } + 8).toInt().coerceIn(l + 1, w); val b = (all.maxOf { it.y } + 8).toInt().coerceIn(t + 1, h)
    val cropped = Bitmap.createBitmap(bmp, l, t, r - l, b - t)
    return ByteArrayOutputStream().also { cropped.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
}

fun humanSize(bytes: Long): String = when {
    bytes < 1024 -> "$bytes B"
    bytes < 1024 * 1024 -> "%.0f KB".format(bytes / 1024.0)
    else -> "%.1f MB".format(bytes / (1024.0 * 1024.0))
}

@Composable
private fun OfflineBanner(text: Int) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(com.iloveyoupdf.app.ui.Brand.Navy).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.CloudOff, null, tint = androidx.compose.ui.graphics.Color.White)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.ilyp_offline_title), color = androidx.compose.ui.graphics.Color.White, style = MaterialTheme.typography.titleSmall)
            Text(stringResource(text), color = androidx.compose.ui.graphics.Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.bodySmall)
        }
    }

}

@Composable
private fun QueuedBanner() {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(scheme.primaryContainer).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.Schedule, null, tint = scheme.primary)
        Spacer(Modifier.width(12.dp))
        Text(stringResource(R.string.ilyp_offline_queued), color = scheme.onPrimaryContainer, style = MaterialTheme.typography.bodyMedium)
    }
}
