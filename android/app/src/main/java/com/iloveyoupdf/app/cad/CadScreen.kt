package com.iloveyoupdf.app.cad

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.tools.ToolCatalog
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.msg
import com.iloveyoupdf.app.ui.toolDesc
import com.iloveyoupdf.app.ui.toolName
import com.kyant.pdfcore.io.PdfLoad
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
private fun Choice(label: String, options: List<String>, selected: String, choose: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { expanded = true }) { Text("$label · $selected ▾") }
        DropdownMenu(expanded, { expanded = false }) {
            for (option in options) DropdownMenuItem(text = { Text(option) }, onClick = {
                choose(option)
                expanded = false
            })
        }
    }
}

@Composable
fun CadScreen(id: String, onBack: () -> Unit) {
    val tool = ToolCatalog.byId(id)!!
    val pdf = tool.out == "dxf"
    val context = LocalContext.current
    val resolver = context.contentResolver
    val scope = rememberCoroutineScope()
    var source by remember { mutableStateOf<Uri?>(null) }
    var drawing by remember { mutableStateOf<Drawing?>(null) }
    var layers by remember { mutableStateOf(emptySet<String>()) }
    var options by remember { mutableStateOf(PlotOptions()) }
    var page by remember { mutableStateOf("1") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var saved by remember { mutableStateOf(false) }
    val fit = msg("cad_fit")
    val all = remember(drawing) { drawing?.shapes?.map { it.layer }?.distinct().orEmpty() }

    fun work(action: suspend () -> Unit) {
        busy = true
        saved = false
        error = ""
        scope.launch {
            try {
                action()
            } catch (e: Exception) {
                error = e.message?.takeIf { it in setOf("scan", "binary", "version", "limit") } ?: "invalid"
            } finally {
                busy = false
            }
        }
    }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) work {
            source = null
            drawing = null
            if (!pdf) {
                val d = withContext(Dispatchers.IO) {
                    requireNotNull(resolver.openInputStream(uri)).use { input ->
                        val bytes = java.io.ByteArrayOutputStream()
                        val buffer = ByteArray(8192)
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            require(bytes.size() + n <= 16000000) { "limit" }
                            bytes.write(buffer,0,n)
                        }
                        parseDxf(bytes.toString("UTF-8"))
                    }
                }
                drawing = d
                layers = d.shapes.map { it.layer }.toSet()
            }
            source = uri
        }
    }
    var output by remember { mutableStateOf<ByteArray?>(null) }
    val save = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument(if (pdf) "image/vnd.dxf" else "application/pdf")
    ) { uri ->
        val data = output
        output = null
        if (uri != null && data != null) work {
            withContext(Dispatchers.IO) {
                requireNotNull(resolver.openOutputStream(uri,"wt")).use { it.write(data) }
            }
            saved = true
        }
    }
    // Validate before opening the destination, so a failed conversion leaves no empty file.
    fun convert() {
        val input = source ?: return
        val index = page.toIntOrNull() ?: 0
        val plotOptions = options
        val selected = layers
        val plan = drawing
        work {
            output = withContext(Dispatchers.IO) {
                PDFBoxResourceLoader.init(context.applicationContext)
                if (pdf) {
                    requireNotNull(resolver.openInputStream(input)).use { stream ->
                        PdfLoad.load(stream).use { doc ->
                            require(index in 1..doc.numberOfPages)
                            extractDxf(doc.getPage(index-1)).toByteArray(Charsets.US_ASCII)
                        }
                    }
                } else plot(requireNotNull(plan), plotOptions, selected)
            }
            save.launch("CAD.${tool.out}")
        }
    }
    val scheme = MaterialTheme.colorScheme
    LazyColumn(
        Modifier.fillMaxSize().background(scheme.background).safeDrawingPadding().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, null) }
                Text(toolName(tool), style = MaterialTheme.typography.titleLarge)
            }
            Text(toolDesc(tool), color = scheme.onSurfaceVariant)
            Text(stringResource(R.string.ilyp_convert_local), style = MaterialTheme.typography.bodySmall)
        }
        item {
            Button(
                onClick = { pick.launch(tool.mimes.toTypedArray()) }, enabled = !busy,
                colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent),
                modifier = Modifier.fillMaxWidth().background(Brush.horizontalGradient(listOf(Brand.Coral, Brand.Red)), CircleShape)
            ) { Text(stringResource(if (pdf) R.string.ilyp_convert_choose_one else R.string.ilyp_convert_choose), color = Color.White) }
            source?.let { Text(it.lastPathSegment.orEmpty().substringAfterLast('/'), maxLines = 2) }
            drawing?.ignored?.takeIf { it.isNotEmpty() }?.let { Text(msg("cad_ignored") + " · " + it.joinToString()) }
        }
        if (pdf) item {
            OutlinedTextField(page, { page = it.filter(Char::isDigit) }, label = { Text(msg("cad_page")) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
        } else item {
            Choice(msg("cad_paper"), listOf("A4","A3","A2","A1",fit), if (options.paper == "fit") fit else options.paper) {
                options = options.copy(paper = if (it == fit) "fit" else it)
            }
            if (options.paper != "fit") Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(options.landscape, { options = options.copy(landscape = it) })
                Text(msg("cad_landscape"))
            }
            val scales = listOf(fit) + listOf(1,2,5,10,20,25,50,100,200,500,1000).map { "1:$it" }
            Choice(msg("cad_scale"), scales, if (options.scale == 0) fit else "1:${options.scale}") {
                options = options.copy(scale = it.substringAfter(':').toIntOrNull() ?: 0)
            }
            Choice(msg("cad_width") + " (mm)", listOf("0.13","0.18","0.25","0.35","0.5","0.7","1.0"), options.width.toString()) {
                options = options.copy(width = it.toDouble())
            }
        }
        item {
            Button(onClick = { convert() },
                enabled = !busy && source != null && (if (pdf) (page.toIntOrNull() ?: 0) > 0 else layers.isNotEmpty()),
                modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.ilyp_ui_save_as)) }
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (error.isNotEmpty()) Text(msg("cad_$error"), color = scheme.error)
            if (saved) Text(stringResource(R.string.ilyp_ui_api_saved))
            if (all.isNotEmpty()) Text(msg("cad_layers") + " · ${layers.size}/${all.size}")
        }
        items(all) { layer ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(layer in layers, { layers = if (it) layers + layer else layers - layer })
                Text(layer)
            }
        }
    }
}
