package com.iloveyoupdf.app.ui.invoice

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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteSweep
import androidx.compose.material.icons.rounded.Done
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Save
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
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.iloveyoupdf.app.invoice.Column as Col
import com.iloveyoupdf.app.invoice.Confidence
import com.iloveyoupdf.app.invoice.InvoiceRow
import com.iloveyoupdf.app.invoice.Source
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.ResultFiles
import com.iloveyoupdf.app.ui.components.ShareCtaButton

private val Amber = Color(0xFFF59E0B)

private fun sourceLabel(s: Source) = when (s) {
    Source.BARCODE -> R.string.ilyp_invoice_source_barcode
    Source.QR -> R.string.ilyp_invoice_source_qr
    Source.TEXT -> R.string.ilyp_invoice_source_text
    Source.OCR -> R.string.ilyp_invoice_source_ocr
    Source.MANUAL -> R.string.ilyp_invoice_source_manual
}

/** "Notas e boletos": NF-e/NFC-e and boletos → table → XLSX/CSV, everything on the phone. */
@Composable
fun InvoiceScreen(onBack: () -> Unit, vm: InvoiceViewModel = viewModel()) {
    val context = LocalContext.current
    val s by vm.state.collectAsState()
    val scheme = MaterialTheme.colorScheme
    val unavailable = stringResource(R.string.ilyp_invoice_camera_unavailable)
    val savedMsg = stringResource(R.string.ilyp_invoice_saved)
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> if (uris.isNotEmpty()) vm.open(uris) }

    // batch: after each read the scanner opens again, until the user backs out of it
    fun scanLoop(count: Int = 0) {
        runCatching {
            val options = GmsBarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_ITF, Barcode.FORMAT_QR_CODE, Barcode.FORMAT_CODE_128).build()
            GmsBarcodeScanning.getClient(context, options).startScan()
                .addOnSuccessListener { b ->
                    val n = count + (b.rawValue?.let(vm::scanned) ?: 0)
                    Toast.makeText(context, context.resources.getQuantityString(R.plurals.ilyp_invoice_scanned, n, n), Toast.LENGTH_SHORT).show()
                    scanLoop(n)
                }
                .addOnFailureListener { Toast.makeText(context, unavailable, Toast.LENGTH_LONG).show() }
        }.onFailure { Toast.makeText(context, unavailable, Toast.LENGTH_LONG).show() }
    }

    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null) }
            Text(stringResource(R.string.ilyp_tool_invoice_reader_name), fontWeight = FontWeight.Bold, fontSize = 20.sp, modifier = Modifier.weight(1f))
            if (s.rows.isNotEmpty()) IconButton(onClick = vm::clear) { Icon(Icons.Rounded.DeleteSweep, contentDescription = stringResource(R.string.ilyp_invoice_clear)) }
        }
        LazyColumn(Modifier.weight(1f).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(stringResource(R.string.ilyp_tool_invoice_reader_desc), color = scheme.onSurfaceVariant, fontSize = 14.sp)
                    Box(Modifier.fillMaxWidth().background(if (scheme.background.luminance() > 0.5f) Brand.Blush else Brand.Red.copy(alpha = 0.16f), RoundedCornerShape(14.dp)).padding(12.dp)) {
                        Text(stringResource(R.string.ilyp_invoice_brazil), fontSize = 13.sp)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { scanLoop() }, enabled = s.busy == null, modifier = Modifier.weight(1f).height(52.dp), colors = ButtonDefaults.buttonColors(containerColor = Brand.Red)) {
                            Icon(Icons.Rounded.QrCodeScanner, null); Spacer(Modifier.width(6.dp)); Text(stringResource(R.string.ilyp_invoice_camera), fontWeight = FontWeight.SemiBold)
                        }
                        OutlinedButton(onClick = { pick.launch(arrayOf("application/pdf", "image/*")) }, enabled = s.busy == null, modifier = Modifier.weight(1f).height(52.dp),
                            border = BorderStroke(2.dp, Brand.Red.copy(alpha = 0.7f))) {
                            Icon(Icons.Rounded.FileOpen, null, tint = Brand.Red); Spacer(Modifier.width(6.dp)); Text(stringResource(R.string.ilyp_invoice_choose), color = Brand.Red, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    s.busy?.let { name ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(18.dp), color = Brand.Red, strokeWidth = 2.dp); Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.ilyp_invoice_reading, name), fontSize = 13.sp)
                        }
                    }
                    OutlinedTextField(value = s.typed, onValueChange = vm::setTyped, modifier = Modifier.fillMaxWidth(), minLines = 2,
                        label = { Text(stringResource(R.string.ilyp_invoice_paste)) }, supportingText = { Text(stringResource(R.string.ilyp_invoice_paste_hint)) },
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace))
                    OutlinedButton(onClick = vm::addTyped, enabled = s.typed.isNotBlank()) {
                        Icon(Icons.Rounded.Add, null); Spacer(Modifier.width(4.dp)); Text(stringResource(R.string.ilyp_invoice_add))
                    }
                    s.notes.forEach { n ->
                        Text(stringResource(n.res, n.arg), color = if (n.error) scheme.error else scheme.onSurfaceVariant, fontSize = 13.sp)
                    }
                    Text(stringResource(R.string.ilyp_invoice_local), color = scheme.onSurfaceVariant, fontSize = 12.sp)
                    if (s.rows.isNotEmpty()) {
                        val low = s.rows.sumOf { it.lowCount }
                        Text(pluralStringResource(R.plurals.ilyp_invoice_rows, s.rows.size, s.rows.size), fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        if (low > 0) Text(pluralStringResource(R.plurals.ilyp_invoice_to_check, low, low), color = Amber, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    } else {
                        Text(stringResource(R.string.ilyp_invoice_empty), color = scheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 24.dp))
                    }
                }
            }
            items(s.rows, key = { it.id }) { row -> RowCard(row, vm) }
            item { Spacer(Modifier.height(8.dp)) }
        }
        if (s.rows.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                ShareCtaButton(onClick = { ResultFiles.share(context, vm.export(InvoiceViewModel.Format.XLSX), InvoiceViewModel.Format.XLSX.mime) },
                    modifier = Modifier.weight(1f), label = stringResource(R.string.ilyp_invoice_share_xlsx), fill = true)
                OutlinedButton(onClick = { ResultFiles.share(context, vm.export(InvoiceViewModel.Format.CSV), InvoiceViewModel.Format.CSV.mime) }) { Text("CSV") }
                IconButton(onClick = { if (vm.save()) Toast.makeText(context, savedMsg, Toast.LENGTH_SHORT).show() }) {
                    Icon(Icons.Rounded.Save, contentDescription = stringResource(R.string.ilyp_invoice_save))
                }
            }
        }
    }
}

private fun Color.luminance() = 0.2126f * red + 0.7152f * green + 0.0722f * blue

@Composable
private fun RowCard(row: InvoiceRow, vm: InvoiceViewModel) {
    val scheme = MaterialTheme.colorScheme
    Card(colors = CardDefaults.cardColors(containerColor = scheme.surfaceVariant.copy(alpha = 0.45f)), shape = RoundedCornerShape(18.dp)) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(row.cells[Col.TYPE]?.value ?: "?", fontWeight = FontWeight.Bold, fontSize = 16.sp, modifier = Modifier.weight(1f))
                Icon(if (row.valid) Icons.Rounded.CheckCircle else Icons.Rounded.Warning, null, tint = if (row.valid) Color(0xFF10B981) else Amber, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(4.dp))
                Text(stringResource(if (row.valid) R.string.ilyp_invoice_status_ok else R.string.ilyp_invoice_status_check), fontSize = 12.sp)
                IconButton(onClick = { vm.remove(row.id) }) { Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.ilyp_invoice_remove)) }
            }
            Text(row.origin, color = scheme.onSurfaceVariant, fontSize = 12.sp, maxLines = 1)
            for ((i, col) in Col.entries.withIndex()) {
                if (col == Col.TYPE || col == Col.STATUS) continue
                val cell = row.cells[col] ?: continue
                val low = cell.confidence == Confidence.LOW
                OutlinedTextField(
                    value = cell.value, onValueChange = { vm.edit(row.id, col, it) }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                    label = { Text(stringResource(InvoiceViewModel.COLUMN_LABELS[i])) },
                    supportingText = { Text(stringResource(sourceLabel(cell.source)) + if (low) " · " + stringResource(R.string.ilyp_invoice_low_legend) else "", fontSize = 11.sp) },
                    textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = if (col == Col.KEY || col == Col.LINE) FontFamily.Monospace else FontFamily.Default),
                    colors = if (low) OutlinedTextFieldDefaults.colors(unfocusedBorderColor = Amber, focusedBorderColor = Amber, unfocusedContainerColor = Amber.copy(alpha = 0.10f)) else OutlinedTextFieldDefaults.colors(),
                    trailingIcon = if (low) ({ IconButton(onClick = { vm.confirm(row.id, col) }) { Icon(Icons.Rounded.Done, contentDescription = stringResource(R.string.ilyp_invoice_confirm), tint = Amber) } }) else null,
                )
            }
        }
    }
}
