package com.iloveyoupdf.app.ui.danfe

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.DeleteSweep
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.danfe.DanfeRenderer
import com.iloveyoupdf.app.danfe.DanfeWarning
import com.iloveyoupdf.app.invoice.NfeKeys
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.ResultFiles
import com.iloveyoupdf.app.ui.components.ShareCtaButton

private val Amber = Color(0xFFB45309)

private fun warningRes(w: DanfeWarning) = when (w) {
    DanfeWarning.NO_PROTOCOL -> R.string.ilyp_danfe_warn_no_protocol
    DanfeWarning.HOMOLOG -> R.string.ilyp_danfe_warn_homolog
    DanfeWarning.NOT_AUTHORIZED -> R.string.ilyp_danfe_warn_not_authorized
    DanfeWarning.CONTINGENCY -> R.string.ilyp_danfe_warn_contingency
}

/** "XML para DANFE": pick NF-e/NFC-e XMLs, get one validated DANFE PDF each (or a ZIP), all on the device. */
@Composable
fun DanfeScreen(onBack: () -> Unit, vm: DanfeViewModel = viewModel()) {
    val context = LocalContext.current
    val s by vm.state.collectAsState()
    val scheme = MaterialTheme.colorScheme
    val savedMsg = stringResource(R.string.ilyp_danfe_saved)
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> if (uris.isNotEmpty()) vm.open(uris) }
    val ok = s.entries.filterIsInstance<DanfeEntry.Ok>()
    val dark = scheme.background.let { 0.2126f * it.red + 0.7152f * it.green + 0.0722f * it.blue } < 0.5f

    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null) }
            Text(stringResource(R.string.ilyp_tool_xml_to_danfe_name), fontWeight = FontWeight.Bold, fontSize = 20.sp, modifier = Modifier.weight(1f))
            if (s.entries.isNotEmpty()) IconButton(onClick = vm::clear) { Icon(Icons.Rounded.DeleteSweep, contentDescription = stringResource(R.string.ilyp_danfe_clear)) }
        }
        LazyColumn(Modifier.weight(1f).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(stringResource(R.string.ilyp_tool_xml_to_danfe_desc), color = scheme.onSurfaceVariant, fontSize = 14.sp)
                    Box(Modifier.fillMaxWidth().background(if (dark) Brand.Red.copy(alpha = 0.16f) else Brand.Blush, RoundedCornerShape(14.dp)).padding(12.dp)) {
                        Text(stringResource(R.string.ilyp_danfe_disclaimer), fontSize = 13.sp)
                    }
                    Button(onClick = { pick.launch(arrayOf("text/xml", "application/xml", "*/*")) }, enabled = s.busy == null,
                        modifier = Modifier.fillMaxWidth().height(52.dp), colors = ButtonDefaults.buttonColors(containerColor = Brand.Red)) {
                        Icon(Icons.Rounded.FileOpen, null); Spacer(Modifier.width(6.dp)); Text(stringResource(R.string.ilyp_danfe_choose), fontWeight = FontWeight.SemiBold)
                    }
                    s.busy?.let { name ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(18.dp), color = Brand.Red, strokeWidth = 2.dp); Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.ilyp_danfe_reading, name), fontSize = 13.sp)
                        }
                    }
                    s.note?.let { Text(stringResource(it, DanfeViewModel.MAX), color = scheme.onSurfaceVariant, fontSize = 13.sp) }
                    Text(stringResource(R.string.ilyp_danfe_local), color = scheme.onSurfaceVariant, fontSize = 12.sp)
                    if (s.entries.isEmpty()) Text(stringResource(R.string.ilyp_danfe_empty), color = scheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 24.dp))
                    else Text(stringResource(R.string.ilyp_danfe_ready, ok.size, s.entries.size), fontWeight = FontWeight.Bold, fontSize = 18.sp)
                }
            }
            items(s.entries, key = { it.id }) { e ->
                Card(colors = CardDefaults.cardColors(containerColor = scheme.surfaceVariant.copy(alpha = 0.5f)), shape = RoundedCornerShape(16.dp)) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (e is DanfeEntry.Ok) Icons.Rounded.CheckCircle else Icons.Rounded.Error, null,
                            tint = if (e is DanfeEntry.Ok) Color(0xFF059669) else scheme.error)
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(e.file, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            when (e) {
                                is DanfeEntry.Ok -> {
                                    Text(pluralStringResource(R.plurals.ilyp_danfe_summary, e.pages, e.kind, e.number, e.series, DanfeRenderer.money(e.total), e.pages), fontSize = 13.sp, color = scheme.onSurfaceVariant)
                                    Text(NfeKeys.formatKey(e.key), fontFamily = FontFamily.Monospace, fontSize = 11.sp, color = scheme.onSurfaceVariant)
                                    e.warnings.forEach { w ->
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Icon(Icons.Rounded.Warning, null, tint = Amber, modifier = Modifier.size(14.dp)); Spacer(Modifier.width(4.dp))
                                            Text(stringResource(warningRes(w)), fontSize = 12.sp, color = Amber)
                                        }
                                    }
                                }
                                is DanfeEntry.Bad -> Text(stringResource(e.error), fontSize = 13.sp, color = scheme.error)
                            }
                        }
                        if (e is DanfeEntry.Ok) {
                            IconButton(onClick = { ResultFiles.share(context, e.pdf, "application/pdf") }) { Icon(Icons.Rounded.Share, stringResource(R.string.ilyp_danfe_share)) }
                            IconButton(onClick = { if (vm.save(e.pdf, "application/pdf")) Toast.makeText(context, savedMsg, Toast.LENGTH_SHORT).show() }) {
                                Icon(Icons.Rounded.Save, stringResource(R.string.ilyp_danfe_save))
                            }
                        }
                    }
                }
            }
            item { Spacer(Modifier.height(8.dp)) }
        }
        if (ok.size > 1) {
            Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                ShareCtaButton(onClick = { ResultFiles.share(context, vm.zip(), "application/zip") }, modifier = Modifier.weight(1f),
                    label = stringResource(R.string.ilyp_danfe_share_zip, ok.size), fill = true)
                OutlinedButton(onClick = { if (vm.save(vm.zip(), "application/zip")) Toast.makeText(context, savedMsg, Toast.LENGTH_SHORT).show() }) {
                    Icon(Icons.Rounded.Save, null); Spacer(Modifier.width(4.dp)); Text(stringResource(R.string.ilyp_danfe_save))
                }
            }
        }
    }
}
