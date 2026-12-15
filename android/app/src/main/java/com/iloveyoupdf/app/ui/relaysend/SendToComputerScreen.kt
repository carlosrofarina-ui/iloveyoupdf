package com.iloveyoupdf.app.ui.relaysend

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.automirrored.rounded.NoteAdd
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.iloveyoupdf.app.relaysend.RelayLink
import com.iloveyoupdf.app.relaysend.SendResult
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.LocalIlypDark

class SendActions(
    val onBack: () -> Unit = {},
    val onAddFiles: () -> Unit = {},
    val onRemove: (PickedFile) -> Unit = {},
    val onScan: () -> Unit = {},
    val onType: (String) -> Unit = {},
    val onUseCode: (String) -> Unit = {},
    val onClearTarget: () -> Unit = {},
    val onSend: () -> Unit = {},
    val onSetServer: (String) -> Boolean = { true },
)

/**
 * "Enviar para o computador": the reverse of the site's "celular → computador" QR. The computer
 * shows the QR (iloveyoupdf.org, Scanner → phone); the app reads it with Google's code scanner (no
 * camera permission) or takes the typed code, and sends the files through the same relay.
 */
@Composable
fun SendToComputerScreen(onBack: () -> Unit, vm: SendToComputerViewModel = viewModel()) {
    val context = LocalContext.current
    val state by vm.state.collectAsState()
    val unavailable = stringResource(R.string.ilyp_send_scanner_unavailable)
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> if (uris.isNotEmpty()) vm.addFiles(uris) }
    SendToComputerContent(
        state,
        SendActions(
            onBack = onBack,
            onAddFiles = { pick.launch(arrayOf("application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/zip")) },
            onRemove = vm::remove,
            onScan = {
                runCatching {
                    val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
                    GmsBarcodeScanning.getClient(context, options).startScan()
                        .addOnSuccessListener { b -> b.rawValue?.let(vm::useCode) }
                        .addOnFailureListener { Toast.makeText(context, unavailable, Toast.LENGTH_LONG).show() }
                }.onFailure { Toast.makeText(context, unavailable, Toast.LENGTH_LONG).show() }
            },
            onType = vm::type,
            onUseCode = vm::useCode,
            onClearTarget = vm::clearTarget,
            onSend = vm::send,
            onSetServer = vm::setServer,
        ),
    )
}

@Composable
private fun palette() = if (LocalIlypDark.current)
    Triple(Color(0xFFF5F6FA), Color(0xFFB7BED0), Brand.NightCard) else Triple(Brand.Navy, Color(0xFF5B6475), Color.White)

@Composable
fun SendToComputerContent(state: SendState, a: SendActions) {
    val (ink, sub, card) = palette()
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = a.onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_send_back), tint = ink) }
            Text(
                stringResource(R.string.ilyp_send_title), color = ink, fontSize = 20.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
        }
        LazyColumn(
            Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item { Text(stringResource(R.string.ilyp_send_subtitle), color = sub, fontSize = 14.sp, lineHeight = 20.sp) }
            item {
                Step(1, stringResource(R.string.ilyp_send_step1), card, ink) {
                    Text(stringResource(R.string.ilyp_send_step1_hint), color = sub, fontSize = 13.sp, lineHeight = 18.sp)
                }
            }
            item { Step(2, stringResource(R.string.ilyp_send_step2), card, ink) { FilesStep(state, a, ink, sub) } }
            item { Step(3, stringResource(R.string.ilyp_send_step3), card, ink) { CodeStep(state, a, ink, sub) } }
            item { ServerRow(state.server, a.onSetServer, sub) }
        }
        Column(Modifier.fillMaxWidth().background(card).navigationBarsPadding().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Status(state, ink)
            val ready = state.target != null && state.files.isNotEmpty() && !state.sending
            Button(
                onClick = a.onSend, enabled = ready,
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Brand.Red, contentColor = Color.White),
            ) {
                if (state.sending) CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
                else Icon(Icons.AutoMirrored.Rounded.Send, null)
                Spacer(Modifier.width(8.dp))
                Text(
                    if (state.sending) stringResource(R.string.ilyp_send_sending, state.sentCount, state.files.size)
                    else stringResource(R.string.ilyp_send_send, state.files.size),
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

@Composable
private fun Step(n: Int, title: String, card: Color, ink: Color, content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(card).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(28.dp).clip(CircleShape).background(Brand.gradient), contentAlignment = Alignment.Center) {
                Text("$n", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            }
            Spacer(Modifier.width(10.dp))
            Text(title, color = ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.semantics { heading() })
        }
        content()
    }
}

@Composable
private fun FilesStep(state: SendState, a: SendActions, ink: Color, sub: Color) {
    state.files.forEach { f ->
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Description, null, tint = Brand.Red)
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f)) {
                Text(f.name, color = ink, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (f.size > 0) Text(sizeLabel(f.size), color = sub, fontSize = 12.sp)
            }
            IconButton(onClick = { a.onRemove(f) }) { Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_send_remove_file, f.name), tint = sub) }
        }
    }
    OutlinedButton(onClick = a.onAddFiles, modifier = Modifier.heightIn(min = 48.dp), shape = RoundedCornerShape(14.dp)) {
        Icon(Icons.AutoMirrored.Rounded.NoteAdd, null, tint = Brand.Red); Spacer(Modifier.width(6.dp))
        Text(stringResource(R.string.ilyp_send_add_files), color = ink)
    }
    Text(stringResource(R.string.ilyp_send_files_hint), color = sub, fontSize = 12.sp)
}

@Composable
private fun CodeStep(state: SendState, a: SendActions, ink: Color, sub: Color) {
    val t = state.target
    if (t != null) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).border(1.5.dp, Brand.Red, RoundedCornerShape(14.dp)).padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Computer, null, tint = Brand.Red)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.ilyp_send_connected), color = ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                Text(
                    t.code.chunked(5).joinToString("-") + " · " + (t.servers.firstOrNull()?.substringAfter("://") ?: ""),
                    color = sub, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            TextButton(onClick = a.onClearTarget, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.ilyp_send_change), color = Brand.Red) }
        }
        return
    }
    Button(
        onClick = a.onScan, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Brand.Navy, contentColor = Color.White),
    ) {
        Icon(Icons.Rounded.QrCodeScanner, null); Spacer(Modifier.width(8.dp))
        Text(stringResource(R.string.ilyp_send_scan_qr), fontWeight = FontWeight.SemiBold)
    }
    Text(stringResource(R.string.ilyp_send_or_type), color = sub, fontSize = 13.sp)
    Row(verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
            value = state.typed, onValueChange = a.onType, singleLine = true, isError = state.badCode,
            label = { Text(stringResource(R.string.ilyp_send_code_label)) },
            supportingText = if (state.badCode) ({ Text(stringResource(R.string.ilyp_send_code_bad)) }) else null,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { a.onUseCode(state.typed) }),
            modifier = Modifier.weight(1f),
        )
        Spacer(Modifier.width(8.dp))
        OutlinedButton(onClick = { a.onUseCode(state.typed) }, enabled = state.typed.isNotBlank(), modifier = Modifier.heightIn(min = 48.dp)) {
            Icon(Icons.Rounded.Link, null, tint = if (state.typed.isNotBlank()) Brand.Red else sub); Spacer(Modifier.width(4.dp))
            Text(stringResource(R.string.ilyp_send_use_code), color = ink)
        }
    }
}

@Composable
private fun ServerRow(server: String, onSet: (String) -> Boolean, sub: Color) {
    var editing by remember { mutableStateOf(false) }
    var value by remember(server) { mutableStateOf(if (server == RelayLink.OFFICIAL) "" else server) }
    var invalid by remember { mutableStateOf(false) }
    if (!editing) {
        TextButton(onClick = { editing = true }, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(stringResource(R.string.ilyp_send_server_label, server.substringAfter("://")), color = sub, fontSize = 12.sp)
        }
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        OutlinedTextField(
            value = value, onValueChange = { value = it; invalid = false }, singleLine = true, isError = invalid,
            label = { Text(stringResource(R.string.ilyp_send_server_field)) },
            placeholder = { Text(RelayLink.OFFICIAL) },
            supportingText = { Text(stringResource(if (invalid) R.string.ilyp_send_server_invalid else R.string.ilyp_send_server_hint)) },
            modifier = Modifier.fillMaxWidth(),
        )
        TextButton(onClick = { if (onSet(value)) editing = false else invalid = true }, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(stringResource(R.string.ilyp_send_server_save), color = Brand.Red)
        }
    }
}

@Composable
private fun Status(state: SendState, ink: Color) {
    val r = state.result ?: return
    val ok = r is SendResult.Sent
    val text = when (r) {
        is SendResult.Sent -> stringResource(R.string.ilyp_send_sent, r.count)
        SendResult.NotFound -> stringResource(R.string.ilyp_send_err_not_found)
        is SendResult.TooLarge -> stringResource(R.string.ilyp_send_err_too_large, r.name)
        is SendResult.BadType -> stringResource(R.string.ilyp_send_err_bad_type, r.name)
        SendResult.TooManyFiles -> stringResource(R.string.ilyp_send_err_too_many)
        SendResult.Busy -> stringResource(R.string.ilyp_send_err_busy)
        SendResult.Network -> stringResource(R.string.ilyp_send_err_network)
    }
    Row(
        Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (ok) { Icon(Icons.Rounded.CheckCircle, null, tint = Brand.Red); Spacer(Modifier.width(8.dp)) }
        Text(text, color = if (ok) ink else MaterialTheme.colorScheme.error, fontSize = 14.sp, fontWeight = FontWeight.Medium)
    }
}

private fun sizeLabel(bytes: Long): String = when {
    bytes >= 1024 * 1024 -> String.format(java.util.Locale.ROOT, "%.1f MB", bytes / 1048576.0)
    bytes >= 1024 -> "${bytes / 1024} KB"
    else -> "$bytes B"
}
