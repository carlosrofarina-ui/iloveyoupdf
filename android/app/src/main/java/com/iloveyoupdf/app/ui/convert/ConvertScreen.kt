package com.iloveyoupdf.app.ui.convert

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.convert.InKind
import com.iloveyoupdf.app.convert.OutKind
import com.iloveyoupdf.app.tools.Field
import com.iloveyoupdf.app.tools.ToolCatalog
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.ResultFiles
import com.iloveyoupdf.app.ui.choiceLabel
import com.iloveyoupdf.app.ui.components.ShareCtaButton
import com.iloveyoupdf.app.ui.fieldLabel
import com.iloveyoupdf.app.ui.msg
import com.iloveyoupdf.app.ui.toolDesc
import com.iloveyoupdf.app.ui.toolName

/** One screen for the on-device image conversions (Convert.SPECS), opened as route "convert/<tool id>". */
@Composable
fun ConvertScreen(toolId: String, onBack: () -> Unit) {
    val vm: ConvertViewModel = viewModel(key = "convert-$toolId")
    vm.toolId = toolId
    val tool = ToolCatalog.byId(toolId)!!
    val spec = vm.spec
    val s by vm.state.collectAsState()
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val light = scheme.background.red * 0.3f + scheme.background.green * 0.6f > 0.5f
    val soft = if (light) Brand.Blush else Brand.Red.copy(alpha = 0.16f)
    val savedMsg = stringResource(R.string.ilyp_convert_saved)
    val pickMany = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { if (it.isNotEmpty()) vm.add(it) }
    val pickOne = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let { u -> vm.add(listOf(u)) } }
    val pick = { if (spec.pages) pickOne.launch(arrayOf("application/pdf")) else pickMany.launch(tool.mimes.toTypedArray()) }
    val busy = s.progress != null
    val pages = vm.pages(s)

    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null) }
            Text(toolName(tool), fontWeight = FontWeight.Bold, fontSize = 20.sp, modifier = Modifier.weight(1f))
        }
        LazyColumn(Modifier.weight(1f).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(toolDesc(tool), color = scheme.onSurfaceVariant, fontSize = 14.sp)
                    if (s.results.isEmpty()) Button(onClick = pick, enabled = !busy, modifier = Modifier.fillMaxWidth().height(56.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Brand.Red), shape = RoundedCornerShape(50)) {
                        Icon(Icons.Rounded.FileOpen, null); Spacer(Modifier.width(8.dp))
                        Text(stringResource(if (spec.pages) R.string.ilyp_convert_choose_one else R.string.ilyp_convert_choose), fontWeight = FontWeight.SemiBold)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Lock, null, Modifier.size(16.dp), tint = scheme.onSurfaceVariant); Spacer(Modifier.width(6.dp))
                        Text(stringResource(R.string.ilyp_convert_local), color = scheme.onSurfaceVariant, fontSize = 12.sp)
                    }
                    if (spec.from == InKind.HEIC) Text(stringResource(R.string.ilyp_convert_heic_note), color = scheme.onSurfaceVariant, fontSize = 12.sp)
                }
            }
            if (s.results.isEmpty()) itemsIndexed(s.files, key = { i, f -> "$i-${f.uri}" }) { i, f ->
                Row(Modifier.fillMaxWidth().background(soft, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(f.name, fontWeight = FontWeight.Medium, maxLines = 1)
                        val count = s.pageCount
                        if (spec.pages && count != null) Text(pluralStringResource(R.plurals.ilyp_convert_pages, count, count), fontSize = 12.sp, color = scheme.onSurfaceVariant)
                    }
                    IconButton(onClick = { vm.remove(i) }, enabled = !busy) { Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_convert_remove, f.name)) }
                }
            }
            if (s.files.isNotEmpty() && s.results.isEmpty()) item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (spec.pages) {
                        val count = s.pageCount
                        val invalid = count != null && pages == null
                        OutlinedTextField(value = s.pageRange, onValueChange = vm::setPageRange, modifier = Modifier.fillMaxWidth(), singleLine = true,
                            label = { Text(fieldLabel("pageRange")) }, placeholder = { Text(if (count != null) "1-$count" else "1-3,5") }, isError = invalid,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
                            supportingText = {
                                Text(when {
                                    invalid -> stringResource(R.string.ilyp_convert_bad_pages, count!!)
                                    pages != null -> pluralStringResource(R.plurals.ilyp_convert_selected, pages.size, pages.size)
                                    else -> msg("field_pageRange_hint")
                                })
                            })
                    }
                    tool.fields.filterIsInstance<Field.Select>().forEach { f ->
                        Text(fieldLabel(f.name), fontWeight = FontWeight.Medium)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            f.choices.forEach { c ->
                                val selected = (if (f.name == "dpi") s.dpi else s.quality) == c
                                FilterChip(selected = selected, onClick = { if (f.name == "dpi") vm.setDpi(c) else vm.setQuality(c) },
                                    label = { Text(choiceLabel(f.name, c).substringBefore(" ("), fontSize = 13.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Brand.Red, selectedLabelColor = androidx.compose.ui.graphics.Color.White))
                            }
                        }
                    }
                    if (spec.to == OutKind.SVG) Box(Modifier.fillMaxWidth().background(soft, RoundedCornerShape(14.dp)).padding(12.dp)) {
                        Text(stringResource(R.string.ilyp_convert_svg_note), fontSize = 13.sp)
                    }
                }
            }
            s.progress?.let { (done, total) ->
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(stringResource(R.string.ilyp_convert_converting, minOf(done + 1, total), total), fontSize = 13.sp)
                        LinearProgressIndicator(progress = { if (total == 0) 0f else done / total.toFloat() }, modifier = Modifier.fillMaxWidth(), color = Brand.Red)
                    }
                }
            }
            s.error?.let { e ->
                item {
                    Text(when (e) {
                        ConvertError.BAD_PAGES -> stringResource(R.string.ilyp_convert_bad_pages, s.pageCount ?: 0)
                        ConvertError.FAILED -> stringResource(R.string.ilyp_convert_failed)
                        ConvertError.HEIC_NEEDS_ANDROID_9 -> stringResource(R.string.ilyp_convert_heic)
                    }, color = scheme.error, fontWeight = FontWeight.Medium)
                }
            }
            if (s.results.isNotEmpty()) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.CheckCircle, null, tint = Brand.Red); Spacer(Modifier.width(8.dp))
                        Text(pluralStringResource(R.plurals.ilyp_convert_ready, s.results.size, s.results.size), fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    }
                    if (s.failed.isNotEmpty()) Text(stringResource(R.string.ilyp_convert_partial, s.failed.joinToString(", ")), color = scheme.error, fontSize = 13.sp)
                }
                itemsIndexed(s.results, key = { _, f -> f.name }) { _, f ->
                    Row(Modifier.fillMaxWidth().background(soft, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(f.name, Modifier.weight(1f), maxLines = 1)
                        Text("${maxOf(1, f.length() / 1024)} KB", fontSize = 12.sp, color = scheme.onSurfaceVariant)
                    }
                }
            }
            item { Spacer(Modifier.height(8.dp)) }
        }
        Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (s.results.isEmpty()) {
                Button(onClick = vm::run, enabled = !busy && s.files.isNotEmpty() && (!spec.pages || pages != null), modifier = Modifier.weight(1f).height(52.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Brand.Red), shape = RoundedCornerShape(50)) {
                    Text(toolName(tool), fontWeight = FontWeight.Bold)
                }
            } else {
                val file = s.bundle ?: s.results.first()
                ShareCtaButton(onClick = { ResultFiles.share(context, file, vm.mime()) }, modifier = Modifier.weight(1f), fill = true,
                    label = if (s.bundle != null) stringResource(R.string.ilyp_convert_share_zip) else stringResource(R.string.ilyp_ui_share))
                IconButton(onClick = { if (vm.save()) Toast.makeText(context, savedMsg, Toast.LENGTH_SHORT).show() }) {
                    Icon(Icons.Rounded.Save, contentDescription = stringResource(R.string.ilyp_convert_save))
                }
                OutlinedButton(onClick = vm::reset, border = BorderStroke(2.dp, Brand.Red.copy(alpha = 0.7f))) {
                    Icon(Icons.Rounded.Refresh, contentDescription = stringResource(R.string.ilyp_convert_again), tint = Brand.Red)
                }
            }
        }
    }
}
