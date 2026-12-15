package com.iloveyoupdf.app.ui.scan

import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.ui.Brand

/** Reads the computer's "Escanear com o celular" QR with Google's code scanner (no camera permission). */
fun scanLiveQr(context: Context, unavailable: String, onCode: (String) -> Unit) {
    runCatching {
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        GmsBarcodeScanning.getClient(context, options).startScan()
            .addOnSuccessListener { b -> b.rawValue?.let(onCode) }
            .addOnFailureListener { Toast.makeText(context, unavailable, Toast.LENGTH_LONG).show() }
    }.onFailure { Toast.makeText(context, unavailable, Toast.LENGTH_LONG).show() }
}

/** "Ao vivo com o computador · Enviando 2 de 3…": live-sending state above the pages. */
@Composable
fun LiveBanner(live: LiveUi, onStop: () -> Unit, modifier: Modifier = Modifier) {
    val bad = live.status == LiveStatus.ENDED || live.status == LiveStatus.INVALID
    val bg = if (bad) Brush.horizontalGradient(listOf(Brand.Navy, Brand.Navy))
    else Brush.horizontalGradient(listOf(Color(0xFFFF6B5B), Brand.Red))
    Row(
        modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)
            .background(bg, RoundedCornerShape(18.dp)).padding(start = 14.dp, top = 10.dp, bottom = 10.dp, end = 4.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        when (live.status) {
            LiveStatus.CONNECTING -> CircularProgressIndicator(Modifier.size(22.dp), color = Color.White, strokeWidth = 2.5.dp)
            LiveStatus.RETRYING -> Icon(Icons.Rounded.CloudOff, null, tint = Color.White)
            LiveStatus.ENDED, LiveStatus.INVALID -> Icon(Icons.Rounded.ErrorOutline, null, tint = Color.White)
            LiveStatus.LIVE -> Icon(Icons.Rounded.Computer, null, tint = Color.White)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            val title = when (live.status) {
                LiveStatus.CONNECTING -> stringResource(R.string.ilyp_live_connecting)
                LiveStatus.RETRYING -> stringResource(R.string.ilyp_live_retrying)
                LiveStatus.ENDED -> stringResource(R.string.ilyp_live_ended)
                LiveStatus.INVALID -> stringResource(R.string.ilyp_live_invalid)
                LiveStatus.LIVE -> stringResource(R.string.ilyp_live_on)
            }
            Text(title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            val detail = when {
                live.status == LiveStatus.INVALID -> null
                live.pending > 0 -> stringResource(R.string.ilyp_live_sending, live.batchSent + 1, live.batchSent + live.pending)
                live.sent > 0 -> pluralStringResource(R.plurals.ilyp_live_sent, live.sent, live.sent)
                live.status == LiveStatus.LIVE -> stringResource(R.string.ilyp_live_hint)
                else -> null
            }
            if (detail != null) Text(detail, color = Color.White.copy(alpha = 0.9f), fontSize = 13.sp)
            if (live.failed > 0) Text(pluralStringResource(R.plurals.ilyp_live_failed, live.failed, live.failed), color = Color.White, fontSize = 13.sp)
        }
        IconButton(onClick = onStop) { Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_live_stop), tint = Color.White) }
    }
}
