package com.iloveyoupdf.app.ui.sign

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Draw
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.Print
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.sign.Handle
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.LocalIlypDark
import com.iloveyoupdf.app.ui.ResultFiles
import com.iloveyoupdf.app.ui.motion.DoneCheck
import com.iloveyoupdf.app.ui.motion.SheetProcessing
import kotlin.math.roundToInt

/** Callbacks of the stateless sign screen. */
class SignActions(
    val onBack: () -> Unit = {},
    val onOpen: () -> Unit = {},
    val onNewSignature: () -> Unit = {},
    val onSelectSignature: (SavedSignature) -> Unit = {},
    val onRender: (Int) -> Unit = {},
    val onTapPage: (Int, Float, Float) -> Unit = { _, _, _ -> },
    val onSelect: (Long?) -> Unit = {},
    val onMove: (Long, Float, Float) -> Unit = { _, _, _ -> },
    val onResize: (Long, Handle, Float, Float) -> Unit = { _, _, _, _ -> },
    val onDelete: (Long) -> Unit = {},
    val onAllPages: (Long) -> Unit = {},
    val onCreate: () -> Unit = {},
    val onSave: () -> Unit = {},
    val onShare: () -> Unit = {},
    val onPrint: () -> Unit = {},
    val onRenameSignature: (SavedSignature, String) -> Unit = { _, _ -> },
    val onDeleteSignature: (SavedSignature) -> Unit = {},
)

/** "Assinar PDF": render the pages, place signatures by drag and resize, sign on the device. */
@Composable
fun SignScreen(onBack: () -> Unit, vm: SignViewModel = viewModel()) {
    val context = LocalContext.current
    val state by vm.state.collectAsState()
    var creating by remember { mutableStateOf(false) }
    val savedMsg = stringResource(R.string.ilyp_sign_saved)
    val open = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> uri?.let(vm::open) }
    if (creating) {
        SignatureCreator(onCancel = { creating = false }, onSave = { bmp, name -> vm.saveSignature(bmp, name); creating = false })
        return
    }
    SignContent(
        state,
        SignActions(
            onBack = onBack,
            onOpen = { open.launch(arrayOf("application/pdf", "image/*")) },
            onNewSignature = { creating = true },
            onSelectSignature = vm::selectSignature,
            onRender = vm::render,
            onTapPage = vm::place,
            onSelect = vm::select,
            onMove = vm::move,
            onResize = vm::resize,
            onDelete = vm::delete,
            onAllPages = vm::applyToAllPages,
            onCreate = vm::export,
            onSave = {
                state.result?.let {
                    if (ResultFiles.saveToDownloads(context, it, "application/pdf") != null) Toast.makeText(context, savedMsg, Toast.LENGTH_SHORT).show()
                }
            },
            onShare = { state.result?.let { ResultFiles.share(context, it, "application/pdf") } },
            onPrint = { state.result?.let { ResultFiles.print(context, it) } },
            onRenameSignature = vm::renameSignature,
            onDeleteSignature = vm::deleteSignature,
        ),
    )
}

@Composable
internal fun signPalette() = if (LocalIlypDark.current)
    Triple(Color(0xFFF5F6FA), Color(0xFFB7BED0), Brand.NightCard) else Triple(Brand.Navy, Color(0xFF5B6475), Color.White)

@Composable
fun SignContent(state: SignState, a: SignActions) {
    val (ink, sub, card) = signPalette()
    Column(Modifier.fillMaxSize().background(androidx.compose.material3.MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = a.onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, null, tint = ink) }
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.ilyp_sign_title), color = ink, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                state.fileName?.let { Text(it, color = sub, fontSize = 12.sp, maxLines = 1) }
            }
            if (state.pages.isNotEmpty()) IconButton(onClick = a.onOpen) { Icon(Icons.Rounded.FileOpen, stringResource(R.string.ilyp_sign_open), tint = ink) }
        }
        if (state.pages.isEmpty()) {
            EmptySign(state.busy, state.error, a.onOpen)
            return@Column
        }
        LazyColumn(
            Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                Text(
                    stringResource(if (state.signatures.isEmpty()) R.string.ilyp_sign_none_yet else R.string.ilyp_sign_tap_hint),
                    color = sub, fontSize = 13.sp,
                )
            }
            items(state.pages.size, key = { it }) { i ->
                LaunchedEffect(i) { a.onRender(i) }
                val (sw, sh) = state.pages[i].shownSize
                Text(stringResource(R.string.ilyp_sign_page_n, i + 1, state.pages.size), color = sub, fontSize = 12.sp)
                Spacer(Modifier.height(4.dp))
                PageCanvas(i, sw / sh, state.rendered[i], state.placements.filter { it.page == i }, state.selectedId, a)
            }
        }
        SignaturesBar(state, a, ink, sub, card)
    }
}

@Composable
private fun EmptySign(busy: Boolean, error: Boolean, onOpen: () -> Unit) {
    val (ink, sub, card) = signPalette()
    Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Spacer(Modifier.height(12.dp))
        Box(
            Modifier.fillMaxWidth(0.62f).aspectRatio(0.707f).clip(RoundedCornerShape(6.dp)).background(card)
                .border(1.dp, Brand.Red.copy(alpha = 0.12f), RoundedCornerShape(6.dp)),
        ) {
            Column(Modifier.padding(28.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                listOf(1f, 0.85f, 0.92f, 0.6f, 0.88f).forEach { w ->
                    Box(Modifier.fillMaxWidth(w).height(6.dp).clip(CircleShape).background(Brand.Blush))
                }
            }
            // a signature line with a hand-drawn flourish: the screen's job at a glance
            Canvas(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(90.dp).padding(horizontal = 24.dp, vertical = 18.dp)) {
                val y = size.height
                drawLine(ink.copy(alpha = 0.3f), Offset(0f, y), Offset(size.width, y), 2f)
                val p = androidx.compose.ui.graphics.Path().apply {
                    moveTo(size.width * 0.08f, y * 0.75f)
                    cubicTo(size.width * 0.2f, -y * 0.2f, size.width * 0.28f, y * 1.1f, size.width * 0.4f, y * 0.5f)
                    cubicTo(size.width * 0.5f, 0f, size.width * 0.55f, y * 0.9f, size.width * 0.66f, y * 0.55f)
                    cubicTo(size.width * 0.75f, y * 0.25f, size.width * 0.82f, y * 0.7f, size.width * 0.92f, y * 0.35f)
                }
                drawPath(p, Brand.Red, style = androidx.compose.ui.graphics.drawscope.Stroke(5f, cap = StrokeCap.Round))
            }
            if (busy) CircularProgressIndicator(Modifier.align(Alignment.Center), color = Brand.Red)
        }
        Spacer(Modifier.height(28.dp))
        Text(stringResource(R.string.ilyp_sign_empty_title), color = ink, fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        Text(stringResource(R.string.ilyp_sign_empty_body), color = sub, fontSize = 15.sp, textAlign = TextAlign.Center, lineHeight = 21.sp)
        if (error) {
            Spacer(Modifier.height(8.dp))
            Text(stringResource(R.string.ilyp_sign_error), color = Brand.Red, fontSize = 14.sp, textAlign = TextAlign.Center)
        }
        Spacer(Modifier.weight(1f))
        BrandButton(stringResource(R.string.ilyp_sign_open), Icons.Rounded.FileOpen, onOpen, Modifier.fillMaxWidth())
        Spacer(Modifier.navigationBarsPadding())
    }
}

@Composable
internal fun BrandButton(label: String, icon: ImageVector?, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    Button(
        onClick = onClick, enabled = enabled, modifier = modifier.height(52.dp),
        contentPadding = PaddingValues(), shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, disabledContainerColor = Color.Transparent),
    ) {
        Row(
            Modifier.fillMaxSize().background(if (enabled) Brand.gradient else androidx.compose.ui.graphics.SolidColor(Color.Gray)),
            horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icon != null) { Icon(icon, null, tint = Color.White); Spacer(Modifier.width(8.dp)) }
            Text(label, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        }
    }
}

/** One page with its signatures: tap to place, drag a signature to move it, drag a corner to resize. */
@Composable
private fun PageCanvas(
    index: Int, aspect: Float, image: ImageBitmap?, placed: List<PlacedSignature>, selectedId: Long?, a: SignActions,
) {
    var size by remember { mutableStateOf(IntSize.Zero) }
    val actions by rememberUpdatedState(a)
    Box(
        Modifier.fillMaxWidth().aspectRatio(aspect).clip(RoundedCornerShape(4.dp)).background(Color.White)
            .border(1.dp, Color(0x22000000), RoundedCornerShape(4.dp))
            .onSizeChanged { size = it }
            .pointerInput(index) {
                detectTapGestures { o ->
                    if (size.width > 0) actions.onTapPage(index, o.x / size.width, o.y / size.height)
                }
            },
    ) {
        if (image != null) Image(image, null, Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds)
        if (size.width > 0) placed.forEach { p -> PlacedView(p, p.id == selectedId, size, a) }
    }
}

@Composable
private fun PlacedView(p: PlacedSignature, selected: Boolean, page: IntSize, a: SignActions) {
    val density = LocalDensity.current
    val actions by rememberUpdatedState(a)
    val x = (p.box.x * page.width).roundToInt(); val y = (p.box.y * page.height).roundToInt()
    val w = p.box.w * page.width; val h = p.box.h * page.height
    with(density) {
        Box(
            Modifier.offset { IntOffset(x, y) }.size(w.toDp(), h.toDp())
                .then(if (selected) Modifier.border(1.5.dp, Brand.Red) else Modifier)
                .pointerInput(p.id) {
                    detectDragGestures(onDragStart = { actions.onSelect(p.id) }) { change, d ->
                        change.consume()
                        actions.onMove(p.id, d.x / page.width, d.y / page.height)
                    }
                }
                .pointerInput(p.id) { detectTapGestures { actions.onSelect(p.id) } },
        ) {
            Image(p.signature.image, null, Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds)
        }
        if (!selected) return
        val handle = 22.dp.toPx()
        listOf(
            Handle.TOP_LEFT to Offset(x.toFloat(), y.toFloat()), Handle.TOP_RIGHT to Offset(x + w, y.toFloat()),
            Handle.BOTTOM_LEFT to Offset(x.toFloat(), y + h), Handle.BOTTOM_RIGHT to Offset(x + w, y + h),
        ).forEach { (hd, c) ->
            Box(
                Modifier.offset { IntOffset((c.x - handle / 2).roundToInt(), (c.y - handle / 2).roundToInt()) }
                    .size(22.dp).clip(CircleShape).background(Color.White).border(3.dp, Brand.Red, CircleShape)
                    .pointerInput(p.id, hd) {
                        detectDragGestures { change, d ->
                            change.consume()
                            actions.onResize(p.id, hd, d.x / page.width, d.y / page.height)
                        }
                    },
            )
        }
        // actions under (or above, near the bottom) the selected signature
        val below = y + h + 44.dp.toPx() < page.height
        var rowW by remember { mutableStateOf(0) }
        Row(
            Modifier.offset {
                // keep the whole row on the page
                val rx = x.coerceAtMost(page.width - rowW).coerceAtLeast(0)
                IntOffset(rx, if (below) (y + h + 8.dp.toPx()).roundToInt() else (y - 44.dp.toPx()).roundToInt())
            }
                .onSizeChanged { rowW = it.width }
                .clip(RoundedCornerShape(12.dp)).background(Brand.Navy).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Chip(Icons.Rounded.ContentCopy, stringResource(R.string.ilyp_sign_all_pages)) { actions.onAllPages(p.id) }
            Chip(Icons.Rounded.Close, stringResource(R.string.ilyp_sign_remove)) { actions.onDelete(p.id) }
        }
    }
}

@Composable
private fun Chip(icon: ImageVector, label: String, onClick: () -> Unit) {
    Row(Modifier.clickable(onClick = onClick).padding(horizontal = 8.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = Color.White, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(4.dp))
        Text(label, color = Color.White, fontSize = 12.sp)
    }
}

@Composable
private fun SignaturesBar(state: SignState, a: SignActions, ink: Color, sub: Color, card: Color) {
    Column(Modifier.fillMaxWidth().background(card).navigationBarsPadding().padding(16.dp, 10.dp)) {
        if (state.busy) {
            SheetProcessing(stringResource(R.string.ilyp_sign_creating), Modifier.fillMaxWidth().padding(vertical = 8.dp), size = 64.dp)
            return@Column
        }
        if (state.result != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                DoneCheck(size = 40.dp)
                Spacer(Modifier.width(10.dp))
                Text(stringResource(R.string.ilyp_sign_done), color = ink, fontWeight = FontWeight.Bold, fontSize = 16.sp, modifier = Modifier.weight(1f))
                IconButton(onClick = a.onPrint) { Icon(Icons.Rounded.Print, stringResource(R.string.ilyp_ui_print), tint = ink) }
            }
            Text(state.result.name, color = sub, fontSize = 12.sp, maxLines = 1)
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = a.onSave, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(16.dp), border = BorderStroke(1.5.dp, Brand.Red)) {
                    Icon(Icons.Rounded.Save, null, tint = Brand.Red); Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.ilyp_sign_save), color = Brand.Red, maxLines = 1)
                }
                com.iloveyoupdf.app.ui.components.ShareCtaButton(onClick = a.onShare, modifier = Modifier.weight(1f), label = stringResource(R.string.ilyp_sign_share), fill = true)
            }
            return@Column
        }
        Text(stringResource(R.string.ilyp_sign_signatures), color = ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
        Spacer(Modifier.height(6.dp))
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (!state.vaultFull) item {
                Column(
                    Modifier.size(width = 96.dp, height = 56.dp).clip(RoundedCornerShape(12.dp))
                        .border(1.5.dp, Brand.Red, RoundedCornerShape(12.dp)).clickable(onClick = a.onNewSignature),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
                ) {
                    Icon(Icons.Rounded.Add, null, tint = Brand.Red)
                    Text(stringResource(R.string.ilyp_sign_new_signature), color = Brand.Red, fontSize = 10.sp, maxLines = 1)
                }
            }
            items(state.signatures, key = { it.id }) { s ->
                val sel = s == state.selectedSignature
                Box(
                    Modifier.size(width = 120.dp, height = 56.dp).clip(RoundedCornerShape(12.dp)).background(Color.White)
                        .border(if (sel) 2.dp else 1.dp, if (sel) Brand.Red else sub.copy(alpha = 0.3f), RoundedCornerShape(12.dp))
                        .clickable { a.onSelectSignature(s) }.padding(8.dp),
                    contentAlignment = Alignment.Center,
                ) { Image(s.image, s.name, Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
            }
        }
        Spacer(Modifier.height(4.dp))
        SavedSignatureManage(state.selectedSignature, state.vaultFull, ink, sub, a.onRenameSignature, a.onDeleteSignature)
        Spacer(Modifier.height(10.dp))
        BrandButton(
            stringResource(if (state.busy) R.string.ilyp_sign_creating else R.string.ilyp_sign_create), Icons.Rounded.Draw,
            a.onCreate, Modifier.fillMaxWidth(), enabled = state.placements.isNotEmpty() && !state.busy,
        )
        if (state.error) Text(stringResource(R.string.ilyp_sign_error), color = Brand.Red, fontSize = 13.sp)
    }
}
