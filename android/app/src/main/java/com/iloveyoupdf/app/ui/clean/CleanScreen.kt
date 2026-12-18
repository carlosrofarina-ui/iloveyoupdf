package com.iloveyoupdf.app.ui.clean

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.clean.CleanLogic
import com.iloveyoupdf.app.clean.Sensitivity
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.ResultFiles
import com.iloveyoupdf.app.ui.components.ShareCtaButton

private val Amber = Color(0xFFF59E0B)

private fun nameRes(id: String) = when (id) {
    "remove-blank-pages" -> R.string.ilyp_tool_remove_blank_pages_name
    "remove-duplicate-pages" -> R.string.ilyp_tool_remove_duplicate_pages_name
    "split-pdf-by-size" -> R.string.ilyp_tool_split_pdf_by_size_name
    else -> R.string.ilyp_tool_split_pdf_by_bookmarks_name
}
private fun descRes(id: String) = when (id) {
    "remove-blank-pages" -> R.string.ilyp_tool_remove_blank_pages_desc
    "remove-duplicate-pages" -> R.string.ilyp_tool_remove_duplicate_pages_desc
    "split-pdf-by-size" -> R.string.ilyp_tool_split_pdf_by_size_desc
    else -> R.string.ilyp_tool_split_pdf_by_bookmarks_desc
}
private fun human(b: Long) = if (b >= 1024 * 1024) "%.1f MB".format(b / 1048576.0) else "${maxOf(1, b / 1024)} KB"

/** The four clean/split tools (same behaviour as the site), all on the device. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CleanScreen(toolId: String, onBack: () -> Unit, vm: CleanViewModel = viewModel(key = "clean-$toolId")) {
    remember(toolId) { vm.toolId = toolId }
    val context = LocalContext.current
    val s by vm.state.collectAsState()
    val scheme = MaterialTheme.colorScheme
    val analyze = toolId == "remove-blank-pages" || toolId == "remove-duplicate-pages"
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) vm.open(uri) }
    val chapters = vm.chapters(s)
    val names = vm.names(s)
    val limit = vm.limitMb(s)

    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null) }
            Text(stringResource(nameRes(toolId)), fontWeight = FontWeight.Bold, fontSize = 20.sp, modifier = Modifier.weight(1f))
        }
        LazyColumn(Modifier.weight(1f).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Text(stringResource(descRes(toolId)), color = scheme.onSurfaceVariant, fontSize = 14.sp)
                Spacer(Modifier.height(10.dp))
                OutlinedButton(onClick = { pick.launch(arrayOf("application/pdf")) }, enabled = !s.busy && s.progress == null,
                    modifier = Modifier.fillMaxWidth().height(52.dp), border = BorderStroke(2.dp, Brand.Red.copy(alpha = 0.7f))) {
                    Icon(Icons.Rounded.FileOpen, null, tint = Brand.Red); Spacer(Modifier.width(6.dp))
                    Text(stringResource(if (s.name == null) R.string.ilyp_clean_choose else R.string.ilyp_clean_other), color = Brand.Red, fontWeight = FontWeight.SemiBold)
                }
                s.name?.let { Text("$it · " + pluralStringResource(R.plurals.ilyp_clean_pages, s.total, s.total), fontSize = 13.sp, color = scheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp)) }
                s.error?.let { Text(stringResource(it), color = scheme.error, fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 8.dp)) }
                s.progress?.let { p ->
                    Text(stringResource(R.string.ilyp_clean_analyzing, p, s.total), modifier = Modifier.padding(top = 8.dp))
                    LinearProgressIndicator(progress = { p / maxOf(1f, s.total.toFloat()) }, color = Brand.Red, modifier = Modifier.fillMaxWidth().padding(top = 4.dp))
                }
            }
            if (toolId == "remove-blank-pages" && s.pages != null) item {
                Text(stringResource(R.string.ilyp_clean_sensitivity), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (l in Sensitivity.entries) FilterChip(selected = s.sensitivity == l, onClick = { vm.setSensitivity(l) },
                        label = { Text(stringResource(when (l) { Sensitivity.LOW -> R.string.ilyp_clean_sens_low; Sensitivity.MEDIUM -> R.string.ilyp_clean_sens_medium; else -> R.string.ilyp_clean_sens_high })) },
                        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Brand.Red, selectedLabelColor = Color.White))
                }
                Text(stringResource(R.string.ilyp_clean_sens_hint), fontSize = 12.sp, color = scheme.onSurfaceVariant)
            }
            if (analyze && s.pages != null) {
                val pages = s.pages!!
                item {
                    Text(if (toolId == "remove-blank-pages") pluralStringResource(R.plurals.ilyp_clean_blank_found, s.removed.size, s.removed.size)
                        else pluralStringResource(R.plurals.ilyp_clean_dup_found, s.groups.size, s.groups.size), fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Text(stringResource(if (toolId == "remove-blank-pages") R.string.ilyp_clean_blank_hint else R.string.ilyp_clean_dup_hint), fontSize = 13.sp, color = scheme.onSurfaceVariant)
                }
                // null = the single "all pages" grid of the blank tool; else the group's number
                val rows: List<Pair<Int?, List<Int>>> = if (toolId == "remove-blank-pages") listOf(null to pages.indices.toList())
                    else s.groups.mapIndexed { gi, g -> gi to g }
                items(rows) { (gi, idx) ->
                    Column {
                        if (gi != null) {
                            val kind = stringResource(if (CleanLogic.normText(pages[idx[0]].text).length >= CleanLogic.MIN_TEXT) R.string.ilyp_clean_by_text else R.string.ilyp_clean_by_image)
                            Text(stringResource(R.string.ilyp_clean_group, gi + 1, idx.joinToString(", ") { (it + 1).toString() }) + " · " + kind,
                                fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 6.dp))
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            for (i in idx) PageCell(i, pages[i], i in s.removed) { vm.toggle(i) }
                        }
                    }
                }
            }
            if (toolId == "split-pdf-by-size" && s.name != null) item {
                OutlinedTextField(value = s.mb, onValueChange = vm::setMb, singleLine = true, isError = limit == null,
                    label = { Text(stringResource(R.string.ilyp_clean_size_label)) }, suffix = { Text("MB") },
                    supportingText = { Text(if (limit == null) stringResource(R.string.ilyp_clean_size_bad) else stringResource(R.string.ilyp_clean_size_hint)) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                s.parts?.let { parts ->
                    Text(pluralStringResource(R.plurals.ilyp_clean_parts_done, parts.size, parts.size), fontWeight = FontWeight.Bold)
                    parts.forEachIndexed { i, (n, b) -> Text(stringResource(R.string.ilyp_clean_part_row, i + 1, pluralStringResource(R.plurals.ilyp_clean_pages, n, n), human(b)), fontSize = 13.sp) }
                }
                if (s.oversized.isNotEmpty()) Row(Modifier.padding(top = 8.dp).background(Amber.copy(alpha = 0.15f), RoundedCornerShape(14.dp)).padding(12.dp)) {
                    Icon(Icons.Rounded.Warning, null, tint = Amber); Spacer(Modifier.width(8.dp))
                    Text(pluralStringResource(R.plurals.ilyp_clean_oversized, s.oversized.size, s.oversized.joinToString(", "), s.mb), fontSize = 13.sp)
                }
            }
            if (toolId == "split-pdf-by-bookmarks" && s.marks != null) {
                if (s.marks!!.isEmpty()) item {
                    Row(Modifier.background(Brand.Red.copy(alpha = 0.12f), RoundedCornerShape(14.dp)).padding(12.dp)) {
                        Icon(Icons.Rounded.Info, null, tint = Brand.Red); Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.ilyp_clean_no_bookmarks), fontSize = 14.sp)
                    }
                } else {
                    val max = CleanLogic.maxLevel(s.marks!!)
                    if (max > 1) item {
                        Text(stringResource(R.string.ilyp_clean_level), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            for (l in 1..max) FilterChip(selected = s.level == l, onClick = { vm.setLevel(l) }, label = { Text(stringResource(R.string.ilyp_clean_level_n, l)) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Brand.Red, selectedLabelColor = Color.White))
                        }
                        Text(stringResource(R.string.ilyp_clean_level_hint), fontSize = 12.sp, color = scheme.onSurfaceVariant)
                    }
                    item { Text(pluralStringResource(R.plurals.ilyp_clean_files, chapters.size, chapters.size), fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                    items(chapters.indices.toList()) { i ->
                        Column(Modifier.fillMaxWidth().background(scheme.surfaceVariant.copy(alpha = 0.45f), RoundedCornerShape(14.dp)).padding(12.dp)) {
                            Text(names[i], fontWeight = FontWeight.Medium)
                            Text(stringResource(R.string.ilyp_clean_range, chapters[i].start + 1, chapters[i].end + 1), fontSize = 12.sp, color = scheme.onSurfaceVariant)
                        }
                    }
                }
            }
            item { Text(stringResource(R.string.ilyp_clean_local), fontSize = 12.sp, color = scheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 8.dp)) }
        }
        val ready = s.name != null && s.progress == null && when (toolId) {
            "split-pdf-by-size" -> true
            "split-pdf-by-bookmarks" -> chapters.isNotEmpty()
            else -> s.pages != null
        }
        if (ready) Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            val res = s.result
            if (res != null) {
                val mime = if (res.name.endsWith(".zip")) "application/zip" else "application/pdf"
                ShareCtaButton(onClick = { ResultFiles.share(context, res, mime) }, modifier = Modifier.weight(1f), fill = true)
                OutlinedButton(onClick = { ResultFiles.saveToDownloads(context, res, mime) }) { Text(stringResource(R.string.ilyp_clean_save)) }
            } else {
                Button(onClick = vm::run, enabled = !s.busy, modifier = Modifier.weight(1f).height(52.dp), colors = ButtonDefaults.buttonColors(containerColor = Brand.Red)) {
                    if (s.busy) { CircularProgressIndicator(Modifier.size(18.dp), color = Color.White, strokeWidth = 2.dp); Spacer(Modifier.width(8.dp)) }
                    Text(when (toolId) {
                        "split-pdf-by-size" -> stringResource(R.string.ilyp_clean_run_size, s.mb)
                        "split-pdf-by-bookmarks" -> pluralStringResource(R.plurals.ilyp_clean_run_bookmarks, chapters.size, chapters.size)
                        else -> pluralStringResource(R.plurals.ilyp_clean_run_remove, s.removed.size, s.removed.size)
                    }, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

/** A page thumbnail, kept or marked for removal (dimmed with a red slash). */
@Composable
private fun PageCell(i: Int, p: PageInfo, gone: Boolean, onToggle: () -> Unit) {
    val tag = stringResource(if (gone) R.string.ilyp_clean_will_remove else R.string.ilyp_clean_keeps)
    val label = stringResource(R.string.ilyp_clean_page, i + 1)
    Column(Modifier.width(96.dp).clip(RoundedCornerShape(14.dp))
        .border(if (gone) 2.dp else 1.dp, if (gone) Brand.Red else MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(14.dp))
        .clickable(onClick = onToggle).semantics { contentDescription = "$label: $tag" }.padding(6.dp)) {
        Box(Modifier.fillMaxWidth().aspectRatio(0.75f).background(Color.White, RoundedCornerShape(8.dp)), contentAlignment = Alignment.Center) {
            Image(p.thumb.asImageBitmap(), null, Modifier.fillMaxSize().alpha(if (gone) 0.3f else 1f))
            if (gone) Box(Modifier.fillMaxWidth(0.75f).height(4.dp).rotate(-30f).background(Brand.Red, RoundedCornerShape(2.dp)))
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("${i + 1}", fontWeight = FontWeight.Bold, fontSize = 13.sp)
            Text(tag, fontSize = 11.sp, color = if (gone) Brand.Red else MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
