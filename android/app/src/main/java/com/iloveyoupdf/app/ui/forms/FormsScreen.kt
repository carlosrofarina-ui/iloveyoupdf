package com.iloveyoupdf.app.ui.forms

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.forms.Box as FBox
import com.iloveyoupdf.app.forms.FormInfo
import com.iloveyoupdf.app.forms.FormKind
import com.iloveyoupdf.app.forms.NewField
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.ResultFiles
import kotlin.math.roundToInt

private val NEW_KINDS = listOf(FormKind.TEXT, FormKind.CHECKBOX, FormKind.RADIO, FormKind.DROPDOWN, FormKind.DATE, FormKind.SIGNATURE)

@Composable
private fun kindLabel(k: FormKind) = stringResource(
    when (k) {
        FormKind.TEXT -> R.string.ilyp_forms_k_text
        FormKind.CHECKBOX -> R.string.ilyp_forms_k_checkbox
        FormKind.RADIO -> R.string.ilyp_forms_k_radio
        FormKind.DROPDOWN -> R.string.ilyp_forms_k_dropdown
        FormKind.LIST -> R.string.ilyp_forms_k_list
        FormKind.DATE -> R.string.ilyp_forms_k_date
        FormKind.SIGNATURE -> R.string.ilyp_forms_k_signature
    },
)

/** "Formulários PDF": fill an AcroForm (validating required fields, optional flatten) or create one. */
@Composable
fun FormsScreen(onBack: () -> Unit, vm: FormsViewModel = viewModel()) {
    val context = LocalContext.current
    val s by vm.state.collectAsState()
    val savedMsg = stringResource(R.string.ilyp_forms_saved)
    val open = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> uri?.let(vm::open) }
    val scheme = MaterialTheme.colorScheme

    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null) }
            Text(stringResource(R.string.ilyp_tool_pdf_forms_name), fontWeight = FontWeight.Bold, fontSize = 20.sp, modifier = Modifier.weight(1f))
            if (s.fileName != null) IconButton(onClick = { open.launch(arrayOf("application/pdf")) }) {
                Icon(Icons.Rounded.FileOpen, contentDescription = stringResource(R.string.ilyp_forms_open))
            }
        }
        if (s.fileName == null) {
            Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                Text(stringResource(R.string.ilyp_tool_pdf_forms_desc), color = scheme.onSurfaceVariant)
                Spacer(Modifier.height(20.dp))
                Button(onClick = { open.launch(arrayOf("application/pdf")) }, enabled = !s.busy, colors = ButtonDefaults.buttonColors(containerColor = Brand.Red)) {
                    if (s.busy) CircularProgressIndicator(Modifier.size(18.dp), color = Color.White, strokeWidth = 2.dp) else Text(stringResource(R.string.ilyp_forms_open))
                }
                if (s.error == FormsError.OPEN) Text(stringResource(R.string.ilyp_forms_open_failed), color = scheme.error, modifier = Modifier.padding(top = 12.dp))
                Spacer(Modifier.height(12.dp))
                Text(stringResource(R.string.ilyp_forms_local), color = scheme.onSurfaceVariant, fontSize = 12.sp)
            }
            return@Column
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = s.tab == FormsTab.FILL, onClick = { vm.setTab(FormsTab.FILL) }, label = { Text(stringResource(R.string.ilyp_forms_fill)) })
                FilterChip(selected = s.tab == FormsTab.CREATE, onClick = { vm.setTab(FormsTab.CREATE) }, label = { Text(stringResource(R.string.ilyp_forms_create)) })
            }
            Text(s.fileName ?: "", color = scheme.onSurfaceVariant, fontSize = 12.sp, maxLines = 1)
            if (s.tab == FormsTab.CREATE) {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = s.kind == null, onClick = { vm.setKind(null) }, label = { Text(stringResource(R.string.ilyp_forms_select)) })
                    NEW_KINDS.forEach { k -> FilterChip(selected = s.kind == k, onClick = { vm.setKind(k) }, label = { Text(kindLabel(k)) }) }
                }
                Text(stringResource(R.string.ilyp_forms_create_hint), color = scheme.onSurfaceVariant, fontSize = 13.sp)
            } else if (s.fields.isNotEmpty()) {
                Text(stringResource(R.string.ilyp_forms_fill_hint), color = scheme.onSurfaceVariant, fontSize = 13.sp)
            }
            PageView(s, vm)
            if (s.tab == FormsTab.FILL) FillPanel(s, vm) else CreatePanel(s, vm)

            val error = when (s.error) {
                FormsError.MISSING -> stringResource(R.string.ilyp_forms_missing, s.missing.joinToString(", "))
                FormsError.NOTHING -> stringResource(R.string.ilyp_forms_nothing)
                FormsError.FAILED -> stringResource(R.string.ilyp_forms_failed)
                FormsError.OPEN -> stringResource(R.string.ilyp_forms_open_failed)
                null -> null
            }
            if (s.tab == FormsTab.CREATE || s.fields.isNotEmpty()) {
                Button(onClick = vm::generate, enabled = !s.busy, modifier = Modifier.fillMaxWidth().height(52.dp), colors = ButtonDefaults.buttonColors(containerColor = Brand.Red)) {
                    if (s.busy) CircularProgressIndicator(Modifier.size(18.dp), color = Color.White, strokeWidth = 2.dp)
                    else Text(stringResource(if (s.tab == FormsTab.FILL) R.string.ilyp_forms_save_fill else R.string.ilyp_forms_save_create), fontWeight = FontWeight.Bold)
                }
            }
            if (error != null) Text(error, color = scheme.error, fontWeight = FontWeight.Medium)
            s.result?.let { file ->
                Text(file.name, color = scheme.onSurfaceVariant, fontSize = 12.sp, maxLines = 1)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        if (ResultFiles.saveToDownloads(context, file, "application/pdf") != null) Toast.makeText(context, savedMsg, Toast.LENGTH_SHORT).show()
                    }) { Text(stringResource(R.string.ilyp_forms_save)) }
                    com.iloveyoupdf.app.ui.components.ShareCtaButton(onClick = { ResultFiles.share(context, file, "application/pdf") }, label = stringResource(R.string.ilyp_forms_share))
                    OutlinedButton(onClick = { ResultFiles.open(context, file, "application/pdf") }) { Text(stringResource(R.string.ilyp_open_with)) }
                }
                if (s.tab == FormsTab.CREATE) OutlinedButton(onClick = vm::fillCreated) { Text(stringResource(R.string.ilyp_forms_try_fill)) }
            }
            Text(stringResource(R.string.ilyp_forms_local), color = scheme.onSurfaceVariant, fontSize = 12.sp)
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun PageView(s: FormsState, vm: FormsViewModel) {
    val scheme = MaterialTheme.colorScheme
    val page = s.page
    if (s.pages.isEmpty()) return
    LaunchedEffect(page, s.rendered.containsKey(page)) { vm.render(page) }
    val (pw, ph) = s.pages[page]
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { vm.goTo(page - 1) }, enabled = page > 0) { Icon(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, stringResource(R.string.ilyp_forms_prev)) }
        Text(stringResource(R.string.ilyp_forms_page_of, page + 1, s.pages.size), fontSize = 13.sp)
        IconButton(onClick = { vm.goTo(page + 1) }, enabled = page < s.pages.size - 1) { Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, stringResource(R.string.ilyp_forms_next)) }
    }
    BoxWithConstraints(
        Modifier.fillMaxWidth().aspectRatio(pw / ph).clip(RoundedCornerShape(6.dp)).background(Color.White).border(1.dp, scheme.outline, RoundedCornerShape(6.dp))
            .pointerInput(s.tab, s.kind, page) {
                detectTapGestures { o -> if (s.tab == FormsTab.CREATE) vm.place(page, o.x / size.width, o.y / size.height) }
            },
    ) {
        val wPx = constraints.maxWidth.toFloat(); val hPx = constraints.maxHeight.toFloat()
        s.rendered[page]?.let { Image(it, contentDescription = null, contentScale = ContentScale.FillBounds, modifier = Modifier.fillMaxSize()) }
            ?: CircularProgressIndicator(Modifier.align(Alignment.Center), color = Brand.Red)
        val density = LocalDensity.current
        fun Modifier.at(b: FBox) = with(density) {
            this@at.offset { IntOffset((b.x * wPx).roundToInt(), (b.y * hPx).roundToInt()) }.size((b.w * wPx).toDp(), (b.h * hPx).toDp())
        }
        // existing fields
        s.fields.forEach { f ->
            f.widgets.filter { it.page == page }.forEach { w ->
                val missing = f.name in s.missing
                val on = when (f.kind) {
                    FormKind.CHECKBOX -> s.valueOf(f) == "true"
                    FormKind.RADIO -> s.valueOf(f) == w.option
                    else -> false
                }
                Box(
                    Modifier.at(w.box)
                        .background(if (s.tab == FormsTab.FILL) Color(0x553B82F6) else Color(0x221B2539))
                        .border(if (missing) 2.dp else 1.dp, if (missing) Brand.Red else Brand.Navy.copy(alpha = 0.4f))
                        .semantics { contentDescription = f.name }
                        .pointerInput(s.tab, s.valueOf(f)) {
                            if (s.tab == FormsTab.FILL) detectTapGestures {
                                when (f.kind) {
                                    FormKind.CHECKBOX -> vm.setValue(f.name, if (on) "" else "true")
                                    FormKind.RADIO -> vm.setValue(f.name, w.option ?: "")
                                    else -> {}
                                }
                            }
                        },
                    contentAlignment = Alignment.CenterStart,
                ) {
                    if (on) Box(Modifier.fillMaxSize().padding(3.dp).clip(if (f.kind == FormKind.RADIO) CircleShape else RoundedCornerShape(2.dp)).background(Brand.Navy))
                    else if (f.kind == FormKind.TEXT || f.kind == FormKind.DATE || f.kind == FormKind.DROPDOWN) {
                        Text(s.valueOf(f), color = Brand.Navy, fontSize = 9.sp, maxLines = 1, modifier = Modifier.padding(horizontal = 2.dp))
                    }
                }
            }
        }
        // fields drawn in the Create tab
        if (s.tab == FormsTab.CREATE) s.drawn.filter { it.page == page }.forEach { f ->
            val active = f.id == s.selectedId
            Box(
                Modifier.at(f.box)
                    .background(Brand.Blush.copy(alpha = 0.85f))
                    .border(if (active) 2.dp else 1.dp, Brand.Red, if (f.kind == FormKind.RADIO) CircleShape else RoundedCornerShape(2.dp))
                    .semantics { contentDescription = f.name }
                    .pointerInput(f.id) { detectTapGestures { vm.select(f.id) } }
                    .pointerInput(f.id, "drag") {
                        detectDragGestures(onDragStart = { vm.select(f.id) }) { c, d -> c.consume(); vm.move(f.id, d.x / wPx, d.y / hPx) }
                    },
            ) {
                if (f.kind != FormKind.CHECKBOX && f.kind != FormKind.RADIO) {
                    Text(f.name + if (f.required) " *" else "", color = Brand.Navy, fontSize = 9.sp, maxLines = 1, modifier = Modifier.padding(horizontal = 2.dp).align(Alignment.CenterStart))
                }
            }
            if (active) {
                val hx = ((f.box.x + f.box.w) * wPx).roundToInt(); val hy = ((f.box.y + f.box.h) * hPx).roundToInt()
                Box(
                    Modifier.offset { IntOffset(hx - 18, hy - 18) }.size(24.dp).clip(CircleShape).background(Brand.Red).border(2.dp, Color.White, CircleShape)
                        .pointerInput(f.id, "resize") { detectDragGestures { c, d -> c.consume(); vm.resize(f.id, d.x / wPx, d.y / hPx) } },
                )
            }
        }
    }
}

@Composable
private fun FillPanel(s: FormsState, vm: FormsViewModel) {
    val scheme = MaterialTheme.colorScheme
    if (s.fields.isEmpty()) {
        Column(Modifier.fillMaxWidth().border(1.dp, Brand.Red.copy(alpha = 0.5f), RoundedCornerShape(16.dp)).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.ilyp_forms_no_fields), fontWeight = FontWeight.SemiBold)
            Text(stringResource(R.string.ilyp_forms_no_fields_hint), color = scheme.onSurfaceVariant, fontSize = 13.sp)
            Button(onClick = { vm.setTab(FormsTab.CREATE) }, colors = ButtonDefaults.buttonColors(containerColor = Brand.Red)) { Text(stringResource(R.string.ilyp_forms_go_create)) }
        }
        return
    }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(scheme.primaryContainer.copy(alpha = 0.5f)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val saved by vm.saved.collectAsState()
        s.fields.forEach { f ->
            FieldEditor(f, s.valueOf(f), f.name in s.missing) { vm.setValue(f.name, it) }
            if (f.kind == FormKind.SIGNATURE && !f.readOnly) {
                SavedSignaturePicker(saved, s.fillSignatures[f.name]) { vm.chooseFillSignature(f.name, it) }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.ilyp_forms_flatten), fontWeight = FontWeight.SemiBold)
                Text(stringResource(R.string.ilyp_forms_flatten_hint), fontSize = 12.sp, color = scheme.onSurfaceVariant)
            }
            Switch(checked = s.flatten, onCheckedChange = vm::setFlatten)
        }
    }
}

@Composable
private fun FieldEditor(f: FormInfo, value: String, missing: Boolean, onChange: (String) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val label = f.name + if (f.required) " *" else ""
    when (f.kind) {
        FormKind.SIGNATURE -> Column {
            Text(label, fontWeight = FontWeight.Medium)
            Text(stringResource(R.string.ilyp_forms_signature_note), fontSize = 12.sp, color = scheme.onSurfaceVariant)
        }
        FormKind.CHECKBOX -> Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = value == "true", onCheckedChange = { onChange(if (it) "true" else "") }, enabled = !f.readOnly)
            Text(label, color = if (missing) scheme.error else scheme.onSurface)
        }
        FormKind.RADIO, FormKind.DROPDOWN, FormKind.LIST -> Column {
            Text(label, fontWeight = FontWeight.Medium, color = if (missing) scheme.error else scheme.onSurface)
            val chosen = value.split("\n").toSet()
            Row(Modifier.horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically) {
                f.options.forEach { o ->
                    if (f.kind == FormKind.LIST) {
                        Checkbox(checked = o in chosen, enabled = !f.readOnly, onCheckedChange = { on ->
                            onChange((if (on) chosen + o else chosen - o).filter { it.isNotBlank() }.joinToString("\n"))
                        })
                    } else {
                        RadioButton(selected = value == o, onClick = { onChange(if (value == o) "" else o) }, enabled = !f.readOnly)
                    }
                    Text(o, modifier = Modifier.padding(end = 10.dp))
                }
            }
        }
        else -> OutlinedTextField(
            value = value, onValueChange = onChange, enabled = !f.readOnly, isError = missing, singleLine = true,
            label = { Text(label) }, modifier = Modifier.fillMaxWidth(),
            placeholder = { if (f.kind == FormKind.DATE) Text(stringResource(R.string.ilyp_forms_date_hint)) },
        )
    }
}

@Composable
private fun CreatePanel(s: FormsState, vm: FormsViewModel) {
    val scheme = MaterialTheme.colorScheme
    val f = s.selected
    Column(Modifier.fillMaxWidth().border(1.dp, scheme.outline, RoundedCornerShape(16.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (f == null) {
            Text(stringResource(R.string.ilyp_forms_none_selected), color = scheme.onSurfaceVariant, fontSize = 13.sp)
        } else {
            Text(kindLabel(f.kind), fontWeight = FontWeight.SemiBold)
            FieldProps(f) { p -> vm.edit(f.id) { p(it) } }
            if (f.kind == FormKind.SIGNATURE) {
                val saved by vm.saved.collectAsState()
                SavedSignaturePicker(saved, s.newSignatures[f.id]) { vm.chooseNewSignature(f.id, it) }
            }
            OutlinedButton(onClick = { vm.delete(f.id) }) { Text(stringResource(R.string.ilyp_forms_delete)) }
        }
        s.drawn.forEach { d ->
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(if (d.id == s.selectedId) scheme.primaryContainer else Color.Transparent)
                .pointerInput(d.id) { detectTapGestures { vm.select(d.id); vm.goTo(d.page); vm.setKind(null) } }.padding(8.dp)) {
                Text("${kindLabel(d.kind)} · ${d.name}${if (d.kind == FormKind.RADIO) " · " + d.option else ""}${if (d.required) " *" else ""}", modifier = Modifier.weight(1f), fontSize = 13.sp, maxLines = 1)
                Text("p.${d.page + 1}", fontSize = 12.sp, color = scheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun FieldProps(f: NewField, edit: ((NewField) -> NewField) -> Unit) {
    OutlinedTextField(
        value = f.name, onValueChange = { v -> edit { it.copy(name = v.replace(Regex("[.\\s]+"), "_")) } }, singleLine = true, modifier = Modifier.fillMaxWidth(),
        label = { Text(stringResource(if (f.kind == FormKind.RADIO) R.string.ilyp_forms_group_name else R.string.ilyp_forms_field_name)) },
    )
    when (f.kind) {
        FormKind.RADIO -> OutlinedTextField(value = f.option, onValueChange = { v -> edit { it.copy(option = v) } }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            label = { Text(stringResource(R.string.ilyp_forms_option_value)) })
        FormKind.DROPDOWN -> OutlinedTextField(value = f.options.joinToString("\n"), onValueChange = { v -> edit { it.copy(options = v.split("\n")) } }, modifier = Modifier.fillMaxWidth(),
            label = { Text(stringResource(R.string.ilyp_forms_options)) }, minLines = 3)
        else -> {}
    }
    when (f.kind) {
        FormKind.TEXT, FormKind.DATE, FormKind.DROPDOWN -> OutlinedTextField(
            value = f.value, onValueChange = { v -> edit { it.copy(value = v) } }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            label = { Text(stringResource(R.string.ilyp_forms_default_value)) },
        )
        FormKind.CHECKBOX, FormKind.RADIO -> Row(verticalAlignment = Alignment.CenterVertically) {
            val on = if (f.kind == FormKind.CHECKBOX) f.value == "true" else f.value.isNotEmpty() && f.value == f.option
            Checkbox(checked = on, onCheckedChange = { c -> edit { it.copy(value = if (!c) "" else if (it.kind == FormKind.CHECKBOX) "true" else it.option) } })
            Text(stringResource(R.string.ilyp_forms_checked_default))
        }
        else -> {}
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.ilyp_forms_required), modifier = Modifier.weight(1f))
        Switch(checked = f.required, onCheckedChange = { c -> edit { it.copy(required = c) } })
    }
    Spacer(Modifier.width(0.dp))
}
