package com.iloveyoupdf.app.ui.sign

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.TabRowDefaults
import androidx.compose.material3.TabRowDefaults.tabIndicatorOffset
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.sign.SignatureBitmaps
import com.iloveyoupdf.app.ui.Brand

enum class SignatureTab { DRAW, TYPE, IMAGE }

/** Ink colours: navy (brand), classic blue, black. */
private val inks = listOf(Brand.Navy, Color(0xFF1D4ED8), Color.Black)

/** Creates a signature by drawing, typing or importing a picture; it is saved on the device. */
@Composable
fun SignatureCreator(
    onCancel: () -> Unit,
    onSave: (Bitmap, String) -> Unit,
    initialTab: SignatureTab = SignatureTab.DRAW,
    initialStrokes: List<List<Offset>> = emptyList(),
    initialText: String = "",
) {
    val context = LocalContext.current
    val (ink, sub, card) = signPalette()
    var tab by remember { mutableStateOf(initialTab) }
    var color by remember { mutableStateOf(inks[0]) }
    val strokes = remember { mutableStateListOf<List<Offset>>().apply { addAll(initialStrokes) } }
    var current by remember { mutableStateOf<List<Offset>>(emptyList()) }
    var pad by remember { mutableStateOf(IntSize.Zero) }
    var text by remember { mutableStateOf(initialText) }
    var picked by remember { mutableStateOf<Bitmap?>(null) }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        uri ?: return@rememberLauncherForActivityResult
        val bmp = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }
        picked = bmp?.let { SignatureBitmaps.fromImage(it) }
    }
    BackHandler(onBack = onCancel)

    fun build(): Bitmap? = when (tab) {
        SignatureTab.DRAW -> SignatureBitmaps.fromStrokes(strokes.map { s -> s.map { it.x to it.y } }, pad.width, pad.height, color.toArgb(), 9f)
        SignatureTab.TYPE -> SignatureBitmaps.fromText(text.trim(), color.toArgb())
        SignatureTab.IMAGE -> picked
    }

    Column(Modifier.fillMaxSize().background(androidx.compose.material3.MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onCancel) { Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_sign_cancel), tint = ink) }
            Text(stringResource(R.string.ilyp_sign_new_signature), color = ink, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        TabRow(
            selectedTabIndex = tab.ordinal, containerColor = Color.Transparent, contentColor = ink,
            indicator = { pos -> TabRowDefaults.SecondaryIndicator(Modifier.tabIndicatorOffset(pos[tab.ordinal]), color = Brand.Red) },
        ) {
            listOf(R.string.ilyp_sign_tab_draw, R.string.ilyp_sign_tab_type, R.string.ilyp_sign_tab_image).forEachIndexed { i, label ->
                Tab(selected = tab.ordinal == i, onClick = { tab = SignatureTab.entries[i] }, text = { Text(stringResource(label)) })
            }
        }
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            when (tab) {
                SignatureTab.DRAW -> Box(
                    Modifier.fillMaxWidth().height(240.dp).clip(RoundedCornerShape(18.dp)).background(Color.White)
                        .border(1.dp, sub.copy(alpha = 0.3f), RoundedCornerShape(18.dp))
                        .onSizeChanged { pad = it }
                        .pointerInput(Unit) {
                            detectDragGestures(
                                onDragStart = { current = listOf(it) },
                                onDragEnd = { strokes.add(current); current = emptyList() },
                            ) { change, _ -> change.consume(); current = current + change.position }
                        },
                ) {
                    if (strokes.isEmpty() && current.isEmpty()) {
                        Text(stringResource(R.string.ilyp_sign_draw_hint), color = Color(0xFF9AA1AE), modifier = Modifier.align(Alignment.Center))
                    }
                    Canvas(Modifier.fillMaxSize()) {
                        // the signing line
                        drawLine(Color(0x33000000), Offset(24f, size.height * 0.72f), Offset(size.width - 24f, size.height * 0.72f), 2f)
                        (strokes + listOf(current)).filter { it.isNotEmpty() }.forEach { s ->
                            val path = Path().apply { moveTo(s[0].x, s[0].y); s.drop(1).forEach { lineTo(it.x, it.y) } }
                            drawPath(path, color, style = Stroke(9f, cap = StrokeCap.Round, join = StrokeJoin.Round))
                        }
                    }
                    if (strokes.isNotEmpty()) {
                        Text(
                            stringResource(R.string.ilyp_sign_clear), color = Brand.Red, fontSize = 13.sp,
                            modifier = Modifier.align(Alignment.TopEnd).clickable { strokes.clear() }.padding(12.dp),
                        )
                    }
                }
                SignatureTab.TYPE -> {
                    OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(stringResource(R.string.ilyp_sign_type_hint)) })
                    Box(
                        Modifier.fillMaxWidth().height(140.dp).clip(RoundedCornerShape(18.dp)).background(Color.White)
                            .border(1.dp, sub.copy(alpha = 0.3f), RoundedCornerShape(18.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(text.ifBlank { stringResource(R.string.ilyp_sign_type_hint) }, color = if (text.isBlank()) Color(0xFF9AA1AE) else color,
                            fontSize = 40.sp, fontFamily = FontFamily.Cursive, fontStyle = FontStyle.Italic, maxLines = 1)
                    }
                }
                SignatureTab.IMAGE -> {
                    Box(
                        Modifier.fillMaxWidth().height(200.dp).clip(RoundedCornerShape(18.dp)).background(Color.White)
                            .border(1.dp, sub.copy(alpha = 0.3f), RoundedCornerShape(18.dp)).clickable { pick.launch("image/*") }.padding(16.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        val p = picked
                        if (p != null) Image(remember(p) { p.asImageBitmap() }, null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                        else Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Icon(Icons.Rounded.PhotoLibrary, null, tint = Brand.Red)
                            Spacer(Modifier.height(6.dp))
                            Text(stringResource(R.string.ilyp_sign_image_pick), color = Brand.Red, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    Text(stringResource(R.string.ilyp_sign_image_hint), color = sub, fontSize = 13.sp)
                }
            }
            if (tab != SignatureTab.IMAGE) Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.ilyp_sign_ink), color = sub, fontSize = 13.sp)
                Spacer(Modifier.width(10.dp))
                inks.forEach { c ->
                    Box(
                        Modifier.padding(end = 10.dp).size(30.dp).clip(CircleShape).background(c)
                            .border(if (c == color) 3.dp else 0.dp, if (c == color) Brand.Red else Color.Transparent, CircleShape)
                            .clickable { color = c },
                    )
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().background(card).navigationBarsPadding().padding(16.dp, 12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OutlinedButton(onClick = onCancel, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(16.dp), border = BorderStroke(1.5.dp, Brand.Red)) {
                Text(stringResource(R.string.ilyp_sign_cancel), color = Brand.Red)
            }
            val name = when (tab) { SignatureTab.TYPE -> text.trim(); else -> "" }
            BrandButton(stringResource(R.string.ilyp_sign_save_signature), null, { build()?.let { onSave(it, name.ifBlank { "Assinatura" }) } }, Modifier.weight(1f))
        }
    }
}
