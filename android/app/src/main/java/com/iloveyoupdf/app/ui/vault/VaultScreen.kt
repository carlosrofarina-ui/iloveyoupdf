package com.iloveyoupdf.app.ui.vault

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.view.WindowManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.PictureAsPdf
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.history.formatSize
import com.iloveyoupdf.app.vault.VaultBiometrics
import com.iloveyoupdf.app.vault.VaultItem
import com.iloveyoupdf.app.vault.VaultLock
import com.iloveyoupdf.app.vault.VaultSession
import com.iloveyoupdf.app.vault.VaultStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.DateFormat
import java.util.Date

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/**
 * The vault. While it's on screen the window is FLAG_SECURE (no screenshots, blank in Recents);
 * it locks — wiping decrypted copies — as soon as the app goes to the background or the screen
 * is left.
 */
@Composable
fun VaultScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val activity = context.findActivity()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(activity, lifecycle) {
        activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val observer = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_STOP && !VaultSession.pickerOpen) VaultSession.lock(context) }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            VaultSession.lock(context)
            activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }
    val lock = remember { VaultLock(context) }
    var setUp by remember { mutableStateOf(lock.isSetUp) }
    val unlocked by VaultSession.unlocked.collectAsState()
    val bioAvailable = remember { VaultBiometrics.available(context) }
    val bioTitle = stringResource(R.string.ilyp_cofre_unlock_title)
    val cancel = stringResource(R.string.ilyp_hist_cancel)
    val askBio = { activity?.let { VaultBiometrics.prompt(it, bioTitle, cancel, onSuccess = {}) } ; Unit }

    when {
        !setUp -> VaultSetupContent(
            biometricsAvailable = bioAvailable, onBack = onBack,
            onCreate = { pin, bio -> lock.setPin(pin); lock.biometricsEnabled = bio; VaultSession.unlock(); setUp = true },
        )
        !unlocked -> {
            val useBio = bioAvailable && lock.biometricsEnabled
            LaunchedEffect(Unit) { if (useBio) askBio() }
            VaultLockContent(
                onBack = onBack, biometrics = useBio, onBiometrics = askBio,
                onPin = { pin -> lock.check(pin) },
                onErase = {
                    VaultStore.get(context).eraseAll(); lock.reset(); VaultSession.lock(context); setUp = false
                },
            )
        }
        else -> VaultUnlocked(onBack)
    }
}

@Composable
private fun VaultUnlocked(onBack: () -> Unit) {
    val context = LocalContext.current
    val store = remember { VaultStore.get(context) }
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<VaultItem>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    var viewing by remember { mutableStateOf<Pair<VaultItem, File>?>(null) }
    var exporting by remember { mutableStateOf<VaultItem?>(null) }
    var error by remember { mutableStateOf(false) }
    fun reload() = scope.launch { items = withContext(Dispatchers.IO) { store.list() } }
    LaunchedEffect(Unit) { reload() }

    val importer = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        VaultSession.pickerOpen = false
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        VaultSession.pickerOpen = false
        busy = true
        scope.launch {
            withContext(Dispatchers.IO) {
                uris.forEach { uri ->
                    runCatching {
                        val name = displayName(context, uri)
                        context.contentResolver.openInputStream(uri)?.use { store.add(it, name, context.contentResolver.getType(uri), sizeOf(context, uri)) }
                    }.onFailure { error = true }
                }
            }
            busy = false; reload()
        }
    }
    val exporter = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("*/*")) { target ->
        VaultSession.pickerOpen = false
        val item = exporting ?: return@rememberLauncherForActivityResult
        exporting = null
        if (target == null) return@rememberLauncherForActivityResult
        scope.launch {
            val ok = withContext(Dispatchers.IO) { runCatching { store.export(item, target); store.delete(item.slot) }.isSuccess }
            if (!ok) error = true
            reload()
        }
    }

    viewing?.let { (item, file) ->
        VaultViewer(item, file, onClose = { viewing = null })
        return
    }
    VaultListContent(
        items = items, busy = busy, onBack = onBack,
        onAdd = { VaultSession.pickerOpen = true; importer.launch(arrayOf("application/pdf", "image/*")) },
        onLock = { VaultSession.lock(context) },
        onOpen = { item ->
            scope.launch {
                val f = withContext(Dispatchers.IO) { runCatching { store.openCopy(item) }.getOrNull() }
                if (f != null) viewing = item to f else error = true
            }
        },
        onExport = { item -> exporting = item; VaultSession.pickerOpen = true; exporter.launch(item.name) },
        onRename = { item, name -> scope.launch { withContext(Dispatchers.IO) { store.rename(item.slot, name) }; reload() } },
        onDelete = { item -> scope.launch { withContext(Dispatchers.IO) { store.delete(item.slot) }; reload() } },
    )
    if (error) AlertDialog(
        onDismissRequest = { error = false },
        text = { Text(stringResource(R.string.ilyp_cofre_error)) },
        confirmButton = { TextButton(onClick = { error = false }) { Text(stringResource(R.string.ilyp_hist_ok)) } },
    )
}

private fun displayName(context: Context, uri: Uri): String =
    context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) c.getString(0) else null
    } ?: uri.lastPathSegment ?: "file"

private fun sizeOf(context: Context, uri: Uri): Long =
    context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else -1L
    } ?: -1L

@Composable
private fun VaultTopBar(title: String, onBack: () -> Unit, actions: @Composable () -> Unit = {}) {
    val scheme = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_hist_back), tint = scheme.onBackground) }
        Text(title, style = MaterialTheme.typography.titleLarge, color = scheme.onBackground, modifier = Modifier.weight(1f).semantics { heading() })
        actions()
    }
}

/** The "no recovery" warning, shown on setup and before erasing. */
@Composable
private fun WarningCard() {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Brand.Blush)
            .border(1.dp, Brand.Red.copy(alpha = 0.4f), RoundedCornerShape(18.dp)).padding(14.dp),
    ) {
        Icon(Icons.Rounded.Warning, null, tint = Brand.Navy)
        Spacer(Modifier.width(10.dp))
        Text(stringResource(R.string.ilyp_cofre_warning), style = MaterialTheme.typography.bodyMedium, color = Brand.Navy)
    }
}

@Composable
fun VaultSetupContent(biometricsAvailable: Boolean, onBack: () -> Unit = {}, onCreate: (String, Boolean) -> Unit = { _, _ -> }) {
    val scheme = MaterialTheme.colorScheme
    var pin by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var bio by remember { mutableStateOf(biometricsAvailable) }
    var understood by remember { mutableStateOf(false) }
    val valid = VaultLock.isValidPin(pin) && pin == confirm && understood
    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        VaultTopBar(stringResource(R.string.ilyp_cofre_title), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.size(64.dp).clip(RoundedCornerShape(20.dp)).background(Brand.gradient), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Lock, null, tint = Color.White, modifier = Modifier.size(32.dp))
            }
            Text(stringResource(R.string.ilyp_cofre_setup_title), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = scheme.onBackground)
            Text(stringResource(R.string.ilyp_cofre_setup_body), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
            WarningCard()
            PinField(pin, { pin = it }, stringResource(R.string.ilyp_cofre_pin_new))
            PinField(confirm, { confirm = it }, stringResource(R.string.ilyp_cofre_pin_confirm),
                error = confirm.isNotEmpty() && confirm != pin)
            if (biometricsAvailable) CheckLine(bio, { bio = it }, stringResource(R.string.ilyp_cofre_use_biometrics))
            CheckLine(understood, { understood = it }, stringResource(R.string.ilyp_cofre_understood))
            Button(
                onClick = { onCreate(pin, bio && biometricsAvailable) }, enabled = valid,
                colors = ButtonDefaults.buttonColors(containerColor = Brand.Red, contentColor = Color.White),
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            ) { Text(stringResource(R.string.ilyp_cofre_create)) }
        }
    }
}

@Composable
private fun PinField(value: String, onChange: (String) -> Unit, label: String, error: Boolean = false) {
    OutlinedTextField(
        value = value, onValueChange = { v -> onChange(v.filter { it.isDigit() }.take(12)) },
        label = { Text(label) }, singleLine = true, isError = error,
        supportingText = { Text(stringResource(if (error) R.string.ilyp_cofre_pin_mismatch else R.string.ilyp_cofre_pin_rule)) },
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun CheckLine(checked: Boolean, onChange: (Boolean) -> Unit, label: String) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(role = Role.Checkbox) { onChange(!checked) }.heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked, null, Modifier.padding(12.dp))
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onBackground)
    }
}

@Composable
fun VaultLockContent(
    onBack: () -> Unit = {},
    biometrics: Boolean = false,
    onBiometrics: () -> Unit = {},
    onPin: (String) -> VaultLock.Result = { VaultLock.Result.Wrong(0) },
    onErase: () -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    var pin by remember { mutableStateOf("") }
    var message by remember { mutableStateOf<String?>(null) }
    var erase by remember { mutableIntStateOf(0) }
    val wrongFmt = stringResource(R.string.ilyp_cofre_pin_wrong)
    val lockedFmt = stringResource(R.string.ilyp_cofre_pin_locked)
    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        VaultTopBar(stringResource(R.string.ilyp_cofre_title), onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Spacer(Modifier.height(24.dp))
            Box(Modifier.size(80.dp).clip(RoundedCornerShape(26.dp)).background(Brand.gradient), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Lock, null, tint = Color.White, modifier = Modifier.size(40.dp))
            }
            Text(stringResource(R.string.ilyp_cofre_locked), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = scheme.onBackground)
            OutlinedTextField(
                value = pin, onValueChange = { v -> pin = v.filter { it.isDigit() }.take(12); message = null },
                label = { Text(stringResource(R.string.ilyp_cofre_pin)) }, singleLine = true, isError = message != null,
                supportingText = { message?.let { Text(it) } },
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    when (val r = onPin(pin)) {
                        VaultLock.Result.Ok -> message = null
                        is VaultLock.Result.Wrong -> message = String.format(wrongFmt, r.triesLeft)
                        is VaultLock.Result.Locked -> message = String.format(lockedFmt, (r.millis + 999) / 1000)
                    }
                    pin = ""
                },
                enabled = VaultLock.isValidPin(pin),
                colors = ButtonDefaults.buttonColors(containerColor = Brand.Red, contentColor = Color.White),
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            ) { Text(stringResource(R.string.ilyp_cofre_unlock)) }
            if (biometrics) {
                OutlinedButton(onClick = onBiometrics, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) {
                    Icon(Icons.Rounded.Fingerprint, null)
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.ilyp_cofre_use_biometrics_now))
                }
            }
            TextButton(onClick = { erase = 1 }, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(stringResource(R.string.ilyp_cofre_forgot), color = scheme.onSurfaceVariant)
            }
        }
    }
    if (erase > 0) AlertDialog(
        onDismissRequest = { erase = 0 },
        title = { Text(stringResource(R.string.ilyp_cofre_erase_title)) },
        text = { WarningCard() },
        confirmButton = { TextButton(onClick = { erase = 0; onErase() }) { Text(stringResource(R.string.ilyp_cofre_erase), color = Brand.Red) } },
        dismissButton = { TextButton(onClick = { erase = 0 }) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
    )
}

@Composable
fun VaultListContent(
    items: List<VaultItem>,
    busy: Boolean = false,
    onBack: () -> Unit = {},
    onAdd: () -> Unit = {},
    onLock: () -> Unit = {},
    onOpen: (VaultItem) -> Unit = {},
    onExport: (VaultItem) -> Unit = {},
    onRename: (VaultItem, String) -> Unit = { _, _ -> },
    onDelete: (VaultItem) -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    var renaming by remember { mutableStateOf<VaultItem?>(null) }
    var deleting by remember { mutableStateOf<VaultItem?>(null) }
    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        VaultTopBar(stringResource(R.string.ilyp_cofre_title), onBack) {
            IconButton(onClick = onLock) { Icon(Icons.Rounded.Lock, stringResource(R.string.ilyp_cofre_lock_now), tint = scheme.primary) }
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp).clip(RoundedCornerShape(16.dp)).background(scheme.surfaceVariant).padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Lock, null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.ilyp_cofre_info), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }
        Button(
            onClick = onAdd, enabled = !busy,
            colors = ButtonDefaults.buttonColors(containerColor = Brand.Red, contentColor = Color.White),
            modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
        ) {
            Icon(Icons.Rounded.Add, null); Spacer(Modifier.width(8.dp))
            Text(stringResource(if (busy) R.string.ilyp_cofre_encrypting else R.string.ilyp_cofre_add))
        }
        if (items.isEmpty()) {
            Text(
                stringResource(R.string.ilyp_cofre_empty), color = scheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.fillMaxWidth().padding(32.dp),
            )
        }
        LazyColumn(contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(items, key = { it.slot }) { item ->
                var menu by remember { mutableStateOf(false) }
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(scheme.surface)
                        .border(1.dp, scheme.outlineVariant, RoundedCornerShape(18.dp))
                        .clickable { onOpen(item) }.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(44.dp).clip(RoundedCornerShape(13.dp)).background(scheme.primaryContainer), contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.PictureAsPdf, null, tint = scheme.primary)
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(item.name, style = MaterialTheme.typography.titleSmall, color = scheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            listOfNotNull(
                                DateFormat.getDateInstance(DateFormat.SHORT).format(Date(item.addedAt)),
                                if (item.sizeBytes > 0) formatSize(item.sizeBytes) else null,
                            ).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant,
                        )
                    }
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, stringResource(R.string.ilyp_hist_more), tint = scheme.onSurfaceVariant) }
                        DropdownMenu(menu, { menu = false }) {
                            DropdownMenuItem({ Text(stringResource(R.string.ilyp_cofre_export)) }, { menu = false; onExport(item) }, leadingIcon = { Icon(Icons.Rounded.Download, null) })
                            DropdownMenuItem({ Text(stringResource(R.string.ilyp_hist_rename)) }, { menu = false; renaming = item }, leadingIcon = { Icon(Icons.Rounded.Edit, null) })
                            DropdownMenuItem({ Text(stringResource(R.string.ilyp_hist_delete)) }, { menu = false; deleting = item }, leadingIcon = { Icon(Icons.Rounded.Delete, null, tint = Brand.Red) })
                        }
                    }
                }
            }
        }
    }
    renaming?.let { item ->
        var text by remember { mutableStateOf(item.name) }
        AlertDialog(
            onDismissRequest = { renaming = null },
            title = { Text(stringResource(R.string.ilyp_hist_rename)) },
            text = { OutlinedTextField(text, { text = it }, singleLine = true) },
            confirmButton = { TextButton(onClick = { onRename(item, text); renaming = null }) { Text(stringResource(R.string.ilyp_hist_ok)) } },
            dismissButton = { TextButton(onClick = { renaming = null }) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
        )
    }
    deleting?.let { item ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(stringResource(R.string.ilyp_cofre_delete_title)) },
            text = { Text(item.name) },
            confirmButton = { TextButton(onClick = { onDelete(item); deleting = null }) { Text(stringResource(R.string.ilyp_hist_delete), color = Brand.Red) } },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
        )
    }
}

/** In-app viewer for a decrypted copy: never handed to another app, so it can't leak to their recents. */
@Composable
private fun VaultViewer(item: VaultItem, file: File, onClose: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val isPdf = item.name.lowercase().endsWith(".pdf") || item.mime == "application/pdf"
    var pages by remember { mutableStateOf<List<Bitmap>>(emptyList()) }
    LaunchedEffect(file) {
        pages = withContext(Dispatchers.IO) {
            runCatching {
                if (isPdf) {
                    ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
                        PdfRenderer(pfd).use { r ->
                            (0 until minOf(r.pageCount, 200)).map { i ->
                                r.openPage(i).use { p ->
                                    val scale = 1200f / maxOf(p.width, p.height)
                                    Bitmap.createBitmap((p.width * scale).toInt().coerceAtLeast(1), (p.height * scale).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
                                        .also { b -> b.eraseColor(android.graphics.Color.WHITE); p.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }
                                }
                            }
                        }
                    }
                } else listOfNotNull(BitmapFactory.decodeFile(file.absolutePath))
            }.getOrDefault(emptyList())
        }
    }
    DisposableEffect(file) { onDispose { file.delete() } }
    androidx.activity.compose.BackHandler(onBack = onClose)
    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        VaultTopBar(item.name, onClose)
        LazyColumn(contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(pages.size) { i ->
                val b = pages[i]
                Image(
                    b.asImageBitmap(), stringResource(R.string.ilyp_cofre_page_n, i + 1),
                    Modifier.fillMaxWidth().aspectRatio(b.width.toFloat() / b.height).clip(RoundedCornerShape(8.dp)),
                )
            }
        }
    }
}
