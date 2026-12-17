package com.iloveyoupdf.app.ui.scan

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Print
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.RotateRight
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.chethan616.clearpdf.scan.rememberDocumentScanner
import com.iloveyoupdf.app.scan.ExportSettings
import com.iloveyoupdf.app.scan.ImageQuality
import com.iloveyoupdf.app.scan.OutputMode
import com.iloveyoupdf.app.scan.PageEdit
import com.iloveyoupdf.app.scan.PageFormat
import com.iloveyoupdf.app.scan.Pt
import com.iloveyoupdf.app.scan.Quad
import com.iloveyoupdf.app.scan.Cleanup
import com.iloveyoupdf.app.scan.ScanFilter
import com.iloveyoupdf.app.scan.ScanMode
import com.iloveyoupdf.app.scan.ScanImageProcessor
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.LocalIlypDark
import com.iloveyoupdf.app.ui.ResultFiles
import com.iloveyoupdf.app.ui.motion.DoneCheck
import com.iloveyoupdf.app.ui.motion.SheetProcessing
import com.iloveyoupdf.app.ui.motion.sharedHero

/** "Escanear documento": camera (ML Kit, automatic edges) or gallery → edit → PDF with watermark. */
@Composable
fun ScannerScreen(onBack: () -> Unit, vm: ScannerViewModel = viewModel(), initial: List<android.net.Uri> = emptyList()) {
    // images shared from another app start the document
    androidx.compose.runtime.LaunchedEffect(initial) { if (initial.isNotEmpty()) vm.add(initial) }
    val context = LocalContext.current
    val state by vm.state.collectAsState()
    var retakeId by remember { mutableStateOf<Long?>(null) }
    val unavailable = stringResource(R.string.ilyp_scan_scanner_unavailable)
    val savedMsg = stringResource(R.string.ilyp_scan_saved)
    val qrUnavailable = stringResource(R.string.ilyp_send_scanner_unavailable)
    val scan = rememberDocumentScanner(
        onPages = { uris -> vm.add(uris, retakeId) },
        onFinished = { retakeId = null },
        onError = { Toast.makeText(context, unavailable, Toast.LENGTH_LONG).show() },
    )
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris -> vm.add(uris) }

    val editing = state.pages.firstOrNull { it.id == state.editingId }
    if (editing != null) {
        BackHandler { vm.startEdit(null) }
        PageEditor(
            source = remember(editing.id) { editing.source },
            initial = editing.edit,
            pageCount = state.pages.size,
            onCancel = { vm.startEdit(null) },
            onApply = { edit, all -> vm.applyEdit(editing.id, edit, all) },
        )
        return
    }
    ScannerContent(
        state = state,
        onBack = onBack,
        onCamera = scan,
        onGallery = { gallery.launch("image/*") },
        onEdit = vm::startEdit,
        onRetake = { id -> retakeId = id; scan() },
        onDelete = vm::remove,
        onMove = vm::move,
        onSettings = vm::settings,
        onMode = vm::setMode,
        onCreate = vm::export,
        onSave = {
            val ok = state.results.all { ResultFiles.saveToDownloads(context, it, "application/pdf") != null }
            if (ok) Toast.makeText(context, savedMsg, Toast.LENGTH_SHORT).show()
        },
        onShare = { ResultFiles.shareAll(context, state.results, "application/pdf") },
        // one print job per PDF (batch mode makes several)
        onPrint = { state.results.forEach { ResultFiles.print(context, it) } },
        onLive = { scanLiveQr(context, qrUnavailable, vm::startLive) },
        onStopLive = vm::stopLive,
    )
}

private val pageShape = RoundedCornerShape(6.dp)

@Composable
private fun palette() = if (LocalIlypDark.current)
    Triple(Color(0xFFF5F6FA), Color(0xFFB7BED0), Brand.NightCard) else Triple(Brand.Navy, Color(0xFF5B6475), Color.White)

@Composable
fun ScannerContent(
    state: ScannerState,
    onBack: () -> Unit = {},
    onCamera: () -> Unit = {},
    onGallery: () -> Unit = {},
    onEdit: (Long) -> Unit = {},
    onRetake: (Long) -> Unit = {},
    onDelete: (Long) -> Unit = {},
    onMove: (Long, Int) -> Unit = { _, _ -> },
    onSettings: (ExportSettings) -> Unit = {},
    onMode: (ScanMode) -> Unit = {},
    onCreate: () -> Unit = {},
    onSave: () -> Unit = {},
    onShare: () -> Unit = {},
    onPrint: () -> Unit = {},
    onLive: () -> Unit = {},
    onStopLive: () -> Unit = {},
) {
    val (ink, sub, card) = palette()
    Column(Modifier.fillMaxSize().background(androidx.compose.material3.MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, null, tint = ink) }
            Text(stringResource(R.string.ilyp_scan_title), color = ink, fontSize = 20.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f).sharedHero("scan-title"))
            if (state.live == null) {
                IconButton(onClick = onLive) { Icon(Icons.Rounded.Computer, stringResource(R.string.ilyp_live_start), tint = ink) }
            }
            if (state.pages.isNotEmpty()) {
                IconButton(onClick = onGallery) { Icon(Icons.Rounded.PhotoLibrary, stringResource(R.string.ilyp_scan_gallery), tint = ink) }
                IconButton(onClick = onCamera) { Icon(Icons.Rounded.CameraAlt, stringResource(R.string.ilyp_scan_camera), tint = Brand.Red) }
            }
        }
        state.live?.let { LiveBanner(it, onStopLive) }
        if (state.pages.isEmpty()) {
            EmptyScanner(state.busy, state.error, state.errorReport, onCamera, onGallery)
            return@Column
        }
        LazyColumn(
            Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item {
                Text(stringResource(R.string.ilyp_scan_pages, state.pages.size), color = sub, fontSize = 14.sp)
            }
            itemsIndexed(state.pages, key = { _, p -> p.id }) { i, page ->
                PageRow(i, page.preview, state.pages.size, card, ink, sub,
                    onEdit = { onEdit(page.id) }, onRetake = { onRetake(page.id) }, onDelete = { onDelete(page.id) },
                    onUp = { onMove(page.id, -1) }, onDown = { onMove(page.id, 1) })
            }
            item { ModePanel(state.mode, card, ink, sub, onMode, state.settings.bookRightToLeft) { rtl -> onSettings(state.settings.copy(bookRightToLeft = rtl)) } }
            item { ExportPanel(state.settings, card, ink, sub, onSettings) }
        }
        BottomAction(state, ink, sub, card, onCreate, onSave, onShare, onPrint)
    }
}

/** The empty state: a blank sheet framed by crop brackets — the scanner's visual motif. */
@Composable
private fun EmptyScanner(busy: Boolean, error: com.iloveyoupdf.app.scan.ScanFailure.Kind?, report: String?, onCamera: () -> Unit, onGallery: () -> Unit) {
    val (ink, sub, card) = palette()
    Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Spacer(Modifier.height(12.dp))
        Box(
            Modifier.fillMaxWidth(0.62f).aspectRatio(0.707f).clip(pageShape).background(card)
                .border(1.dp, Brand.Red.copy(alpha = 0.12f), pageShape),
            contentAlignment = Alignment.Center,
        ) {
            Canvas(Modifier.fillMaxSize().padding(14.dp)) { cropBrackets(Brand.Red, 28.dp.toPx(), 4.dp.toPx()) }
            Column(Modifier.padding(36.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                listOf(1f, 0.85f, 0.92f, 0.6f, 0f, 0.9f, 0.75f).forEach { w ->
                    Box(Modifier.fillMaxWidth(w).height(6.dp).clip(CircleShape).background(if (w == 0f) Color.Transparent else Brand.Blush))
                }
            }
            if (busy) CircularProgressIndicator(color = Brand.Red)
        }
        Spacer(Modifier.height(28.dp))
        Text(stringResource(R.string.ilyp_scan_empty_title), color = ink, fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        Text(stringResource(R.string.ilyp_scan_empty_body), color = sub, fontSize = 15.sp, textAlign = TextAlign.Center, lineHeight = 21.sp)
        if (error != null) {
            Spacer(Modifier.height(8.dp))
            ScanErrorNote(error, report)
        }
        Spacer(Modifier.weight(1f))
        GradientButton(stringResource(R.string.ilyp_scan_camera), Icons.Rounded.CameraAlt, onCamera, Modifier.fillMaxWidth())
        Spacer(Modifier.height(10.dp))
        OutlinedButton(
            onClick = onGallery, modifier = Modifier.fillMaxWidth().height(52.dp),
            border = BorderStroke(1.5.dp, Brand.Red), shape = RoundedCornerShape(16.dp),
        ) {
            Icon(Icons.Rounded.PhotoLibrary, null, tint = Brand.Red)
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.ilyp_scan_gallery), color = Brand.Red, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.navigationBarsPadding())
    }
}

/** Four L-shaped corner marks inside the draw area. */
private fun DrawScope.cropBrackets(color: Color, len: Float, width: Float) {
    val w = size.width; val h = size.height
    val corners = listOf(Offset(0f, 0f) to Offset(1f, 1f), Offset(w, 0f) to Offset(-1f, 1f), Offset(w, h) to Offset(-1f, -1f), Offset(0f, h) to Offset(1f, -1f))
    for ((c, d) in corners) {
        drawLine(color, c, c + Offset(len * d.x, 0f), width, StrokeCap.Round)
        drawLine(color, c, c + Offset(0f, len * d.y), width, StrokeCap.Round)
    }
}

@Composable
private fun GradientButton(label: String, icon: ImageVector?, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    Button(
        onClick = onClick, enabled = enabled, modifier = modifier.height(52.dp),
        contentPadding = PaddingValues(), shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, disabledContainerColor = Color.Transparent),
    ) {
        Row(
            Modifier.fillMaxSize().background(if (enabled) Brand.gradient else Brush.linearGradient(listOf(Color.Gray, Color.Gray))),
            horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icon != null) { Icon(icon, null, tint = Color.White); Spacer(Modifier.width(8.dp)) }
            Text(label, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        }
    }
}

@Composable
private fun PageRow(
    index: Int, preview: ImageBitmap, count: Int, card: Color, ink: Color, sub: Color,
    onEdit: () -> Unit, onRetake: () -> Unit, onDelete: () -> Unit, onUp: () -> Unit, onDown: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(card).clickable(onClick = onEdit).padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box {
            Image(preview, null, Modifier.width(64.dp).height(86.dp).clip(pageShape).border(1.dp, sub.copy(alpha = 0.25f), pageShape), contentScale = ContentScale.Crop)
            Box(
                Modifier.align(Alignment.TopStart).padding(4.dp).size(22.dp).clip(CircleShape).background(Brand.Red),
                contentAlignment = Alignment.Center,
            ) { Text("${index + 1}", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.ilyp_scan_page_n, index + 1), color = ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Row {
                SmallIcon(Icons.Rounded.Edit, R.string.ilyp_scan_edit, ink, onEdit)
                SmallIcon(Icons.Rounded.Refresh, R.string.ilyp_scan_retake, ink, onRetake)
                SmallIcon(Icons.Rounded.Delete, R.string.ilyp_scan_delete, Brand.Red, onDelete)
            }
        }
        Column {
            SmallIcon(Icons.Rounded.ArrowUpward, R.string.ilyp_scan_move_up, if (index > 0) ink else sub.copy(alpha = 0.3f), onUp)
            SmallIcon(Icons.Rounded.ArrowDownward, R.string.ilyp_scan_move_down, if (index < count - 1) ink else sub.copy(alpha = 0.3f), onDown)
        }
    }
}

@Composable
private fun SmallIcon(icon: ImageVector, label: Int, tint: Color, onClick: () -> Unit) =
    IconButton(onClick = onClick, modifier = Modifier.size(40.dp)) { Icon(icon, stringResource(label), tint = tint, modifier = Modifier.size(20.dp)) }

@Composable
private fun <T> ChoiceRow(title: Int, options: List<Pair<T, Int>>, selected: T, ink: Color, onSelect: (T) -> Unit) {
    Text(stringResource(title), color = ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEach { (value, label) ->
            FilterChip(
                selected = value == selected, onClick = { onSelect(value) },
                label = { Text(stringResource(label)) },
                colors = FilterChipDefaults.filterChipColors(
                    selectedContainerColor = Brand.Red, selectedLabelColor = Color.White, labelColor = ink,
                ),
            )
        }
    }
}

@Composable
private fun ModePanel(
    mode: ScanMode, card: Color, ink: Color, sub: Color, onMode: (ScanMode) -> Unit,
    bookRightToLeft: Boolean = false, onBookOrder: (Boolean) -> Unit = {},
) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(card).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        ChoiceRow(
            R.string.ilyp_scan_mode,
            listOf(
                ScanMode.DOCUMENT to R.string.ilyp_scan_mode_document, ScanMode.BOOK to R.string.ilyp_scan_mode_book,
                ScanMode.ID_CARD to R.string.ilyp_scan_mode_id, ScanMode.RECEIPT to R.string.ilyp_scan_mode_receipt,
                ScanMode.WHITEBOARD to R.string.ilyp_scan_mode_whiteboard, ScanMode.SLIDES to R.string.ilyp_scan_mode_slides,
                ScanMode.EXAM to R.string.ilyp_scan_mode_exam,
            ),
            mode, ink, onMode,
        )
        Text(
            stringResource(when (mode) {
                ScanMode.DOCUMENT -> R.string.ilyp_scan_mode_document_hint
                ScanMode.SLIDES -> R.string.ilyp_scan_mode_slides_hint
                ScanMode.EXAM -> R.string.ilyp_scan_mode_exam_hint
                ScanMode.BOOK -> R.string.ilyp_scan_mode_book_hint
                ScanMode.ID_CARD -> R.string.ilyp_scan_mode_id_hint
                ScanMode.RECEIPT -> R.string.ilyp_scan_mode_receipt_hint
                ScanMode.WHITEBOARD -> R.string.ilyp_scan_mode_whiteboard_hint
            }),
            color = sub, fontSize = 12.sp, lineHeight = 16.sp,
        )
        if (mode == ScanMode.BOOK) {
            ChoiceRow(
                R.string.ilyp_scan_book_order,
                listOf(false to R.string.ilyp_scan_book_ltr, true to R.string.ilyp_scan_book_rtl),
                bookRightToLeft, ink, onBookOrder,
            )
        }
    }
}

@Composable
private fun ExportPanel(s: ExportSettings, card: Color, ink: Color, sub: Color, onChange: (ExportSettings) -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(card).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        ChoiceRow(R.string.ilyp_scan_output, listOf(OutputMode.SINGLE_PDF to R.string.ilyp_scan_out_single, OutputMode.PDF_PER_IMAGE to R.string.ilyp_scan_out_batch), s.mode, ink) { onChange(s.copy(mode = it)) }
        ChoiceRow(R.string.ilyp_scan_page_size, listOf(PageFormat.A4 to R.string.ilyp_scan_size_a4, PageFormat.LETTER to R.string.ilyp_scan_size_letter, PageFormat.FIT to R.string.ilyp_scan_size_fit), s.format, ink) { onChange(s.copy(format = it)) }
        ChoiceRow(R.string.ilyp_scan_quality, listOf(ImageQuality.HIGH to R.string.ilyp_scan_q_high, ImageQuality.MEDIUM to R.string.ilyp_scan_q_medium, ImageQuality.LOW to R.string.ilyp_scan_q_low), s.quality, ink) { onChange(s.copy(quality = it)) }
        ChoiceRow(R.string.ilyp_scan_ocr, listOf(true to R.string.ilyp_scan_ocr_on, false to R.string.ilyp_scan_ocr_off), s.ocr, ink) { onChange(s.copy(ocr = it)) }
        Text(stringResource(R.string.ilyp_scan_watermark_note), color = sub, fontSize = 12.sp, lineHeight = 16.sp)
    }
}

@Composable
private fun BottomAction(state: ScannerState, ink: Color, sub: Color, card: Color, onCreate: () -> Unit, onSave: () -> Unit, onShare: () -> Unit, onPrint: () -> Unit) {
    Column(Modifier.fillMaxWidth().background(card).navigationBarsPadding().padding(16.dp, 12.dp)) {
        if (state.busy) {
            SheetProcessing(stringResource(R.string.ilyp_scan_creating), Modifier.fillMaxWidth().padding(vertical = 8.dp), size = 64.dp)
        } else if (state.results.isNotEmpty()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                DoneCheck(size = 40.dp)
                Spacer(Modifier.width(10.dp))
                Text(stringResource(R.string.ilyp_scan_done_title), color = ink, fontWeight = FontWeight.Bold, fontSize = 16.sp, modifier = Modifier.weight(1f))
                IconButton(onClick = onPrint) { Icon(Icons.Rounded.Print, stringResource(R.string.ilyp_ui_print), tint = ink) }
            }
            state.results.take(3).forEach { Text(it.name, color = sub, fontSize = 12.sp, maxLines = 1) }
            if (state.results.size > 3) Text("+${state.results.size - 3}", color = sub, fontSize = 12.sp)
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = onSave, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(16.dp), border = BorderStroke(1.5.dp, Brand.Red)) {
                    Icon(Icons.Rounded.Save, null, tint = Brand.Red); Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.ilyp_scan_save), color = Brand.Red, maxLines = 1)
                }
                com.iloveyoupdf.app.ui.components.ShareCtaButton(onClick = onShare, modifier = Modifier.weight(1f), label = stringResource(R.string.ilyp_scan_share), fill = true)
            }
        } else {
            state.error?.let { ScanErrorNote(it, state.errorReport) }
            GradientButton(
                stringResource(if (state.busy) R.string.ilyp_scan_creating else R.string.ilyp_scan_create), null,
                onCreate, Modifier.fillMaxWidth(), enabled = !state.busy,
            )
        }
    }
}

// ── Editor ──

enum class CropMode { CORNERS, RECT }

/** Edits one page: crop (4 corners with perspective, or rectangle), rotate, filter; for this page or all. */
@Composable
fun PageEditor(
    source: android.graphics.Bitmap,
    initial: PageEdit,
    pageCount: Int,
    onCancel: () -> Unit,
    onApply: (PageEdit, Boolean) -> Unit,
    initialMode: CropMode = CropMode.CORNERS,
) {
    val (ink, sub, card) = palette()
    var edit by remember { mutableStateOf(initial) }
    var mode by remember { mutableStateOf(initialMode) }
    val image = remember(source) { source.asImage() }
    // the whole look (mode, cleanups, filter) on the uncropped page, computed off the main thread
    val filtered by androidx.compose.runtime.produceState(image, source, edit.filter, edit.cleanups, edit.mode) {
        value = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) {
            ScanImageProcessor.filter(ScanImageProcessor.enhance(source, edit.copy(crop = Quad.FULL, rotation = 0)), edit.filter).asImage()
        }
    }
    Column(Modifier.fillMaxSize().background(androidx.compose.material3.MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onCancel) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_scan_cancel), tint = ink) }
            Text(stringResource(R.string.ilyp_scan_edit), color = ink, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            IconButton(onClick = { edit = PageEdit() }) { Icon(Icons.Rounded.Refresh, stringResource(R.string.ilyp_scan_reset), tint = ink) }
            IconButton(onClick = { edit = edit.rotated() }) { Icon(Icons.Rounded.RotateRight, stringResource(R.string.ilyp_scan_rotate), tint = ink) }
        }
        Box(Modifier.weight(1f).fillMaxWidth().padding(20.dp), contentAlignment = Alignment.Center) {
            CropView(filtered, image.width, image.height, edit.crop, edit.rotation, mode) { edit = edit.copy(crop = it) }
        }
        Column(Modifier.fillMaxWidth().background(card).navigationBarsPadding().padding(16.dp, 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            ChoiceRow(R.string.ilyp_scan_crop, listOf(CropMode.CORNERS to R.string.ilyp_scan_crop_corners, CropMode.RECT to R.string.ilyp_scan_crop_rect), mode, ink) {
                mode = it
                if (it == CropMode.RECT) edit = edit.copy(crop = edit.crop.boundingRect())
            }
            ChoiceRow(
                R.string.ilyp_scan_filter,
                listOf(ScanFilter.ORIGINAL to R.string.ilyp_scan_filter_original, ScanFilter.ENHANCED to R.string.ilyp_scan_filter_enhanced, ScanFilter.GRAYSCALE to R.string.ilyp_scan_filter_gray, ScanFilter.BLACK_WHITE to R.string.ilyp_scan_filter_bw),
                edit.filter, ink,
            ) { edit = edit.copy(filter = it) }
            Text(stringResource(R.string.ilyp_scan_cleanup), color = ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    Cleanup.CREASES to R.string.ilyp_scan_cleanup_creases,
                    Cleanup.BLEED_THROUGH to R.string.ilyp_scan_cleanup_bleed,
                    Cleanup.MOIRE to R.string.ilyp_scan_cleanup_moire,
                    Cleanup.SHADOWS to R.string.ilyp_scan_cleanup_shadows,
                ).forEach { (c, label) ->
                    FilterChip(
                        selected = c in edit.cleanups, onClick = { edit = edit.toggled(c) },
                        label = { Text(stringResource(label)) },
                        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Brand.Red, selectedLabelColor = Color.White, labelColor = ink),
                    )
                }
            }
            Spacer(Modifier.height(4.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (pageCount > 1) {
                    OutlinedButton(onClick = { onApply(edit, true) }, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(16.dp), border = BorderStroke(1.5.dp, Brand.Red)) {
                        Text(stringResource(R.string.ilyp_scan_apply_all), color = Brand.Red, maxLines = 1)
                    }
                }
                GradientButton(stringResource(R.string.ilyp_scan_apply_one), null, { onApply(edit, false) }, Modifier.weight(1f))
            }
        }
    }
}

private fun android.graphics.Bitmap.asImage(): ImageBitmap = asImageBitmap()

private fun Quad.boundingRect(): Quad {
    val xs = points.map { it.x }; val ys = points.map { it.y }
    return Quad.rect(xs.min(), ys.min(), xs.max(), ys.max())
}

/** Moves corner [i] to [p]; in RECT mode the neighbours follow so it stays a rectangle. */
internal fun Quad.moveCorner(i: Int, p: Pt, mode: CropMode): Quad {
    val c = Pt(p.x.coerceIn(0f, 1f), p.y.coerceIn(0f, 1f))
    if (mode == CropMode.CORNERS) return when (i) { 0 -> copy(tl = c); 1 -> copy(tr = c); 2 -> copy(br = c); else -> copy(bl = c) }
    return when (i) {
        0 -> Quad.rect(c.x, c.y, br.x, br.y)
        1 -> Quad.rect(bl.x, c.y, c.x, bl.y)
        2 -> Quad.rect(tl.x, tl.y, c.x, c.y)
        else -> Quad.rect(c.x, tr.y, tr.x, c.y)
    }
}

/** The page with its crop outline and four draggable corner handles; rotation shows as a turned view. */
@Composable
private fun CropView(image: ImageBitmap, w: Int, h: Int, crop: Quad, rotation: Int, mode: CropMode, onCrop: (Quad) -> Unit) {
    var box by remember { mutableStateOf(IntSize.Zero) }
    var dragging by remember { mutableStateOf(-1) }
    val current by androidx.compose.runtime.rememberUpdatedState(crop)
    val modeNow by androidx.compose.runtime.rememberUpdatedState(mode)
    Box(
        Modifier.aspectRatio(w.toFloat() / h).onSizeChanged { box = it }
            .graphicsLayer {
                rotationZ = rotation.toFloat()
                // A quarter turn swaps width and height: shrink so the turned page still fits.
                val s = if (rotation % 180 != 0) minOf(w.toFloat() / h, h.toFloat() / w) else 1f
                scaleX = s; scaleY = s
            }
            .pointerInput(Unit) {
                detectDragGestures(
                    onDragStart = { o ->
                        val pts = current.points.map { Offset(it.x * box.width, it.y * box.height) }
                        dragging = pts.indices.minBy { (pts[it] - o).getDistance() }
                            .takeIf { (pts[it] - o).getDistance() < 64.dp.toPx() } ?: -1
                    },
                    onDragEnd = { dragging = -1 },
                ) { change, _ ->
                    if (dragging >= 0 && box.width > 0) {
                        val p = change.position
                        onCrop(current.moveCorner(dragging, Pt(p.x / box.width, p.y / box.height), modeNow))
                    }
                }
            },
    ) {
        Image(image, null, Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds)
        Canvas(Modifier.fillMaxSize()) {
            val pts = crop.points.map { Offset(it.x * size.width, it.y * size.height) }
            val outline = Path().apply { moveTo(pts[0].x, pts[0].y); pts.drop(1).forEach { lineTo(it.x, it.y) }; close() }
            val shade = Path().apply {
                addRect(androidx.compose.ui.geometry.Rect(0f, 0f, size.width, size.height))
                addPath(outline)
                fillType = androidx.compose.ui.graphics.PathFillType.EvenOdd
            }
            drawPath(shade, Color.Black.copy(alpha = 0.45f))
            drawPath(outline, Brand.Red, style = Stroke(2.dp.toPx()))
            pts.forEach {
                drawCircle(Color.White, 11.dp.toPx(), it)
                drawCircle(Brand.Red, 11.dp.toPx(), it, style = Stroke(3.dp.toPx()))
            }
        }
    }
}

/** The reason in red and, when there is a technical report, "Compartilhar relatório". */
@Composable
internal fun ScanErrorNote(kind: com.iloveyoupdf.app.scan.ScanFailure.Kind, report: String?) {
    val context = LocalContext.current
    val msg = when (kind) {
        com.iloveyoupdf.app.scan.ScanFailure.Kind.READ -> R.string.ilyp_scan_error_read
        com.iloveyoupdf.app.scan.ScanFailure.Kind.FORMAT -> R.string.ilyp_scan_error_format
        com.iloveyoupdf.app.scan.ScanFailure.Kind.MEMORY -> R.string.ilyp_scan_error_memory
        com.iloveyoupdf.app.scan.ScanFailure.Kind.STORAGE -> R.string.ilyp_scan_error_storage
        com.iloveyoupdf.app.scan.ScanFailure.Kind.OTHER -> R.string.ilyp_scan_error
    }
    val subject = stringResource(R.string.ilyp_crash_share_subject)
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
        Text(stringResource(msg), color = Brand.Red, fontSize = 14.sp, textAlign = TextAlign.Center)
        if (report != null) {
            androidx.compose.material3.TextButton(onClick = {
                runCatching {
                    context.startActivity(android.content.Intent.createChooser(
                        com.iloveyoupdf.app.crash.CrashReporter.shareIntent(report, subject), null,
                    ).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
                }
            }) { Text(stringResource(R.string.ilyp_crash_share), color = Brand.Red, fontWeight = FontWeight.SemiBold) }
        }
    }
}
