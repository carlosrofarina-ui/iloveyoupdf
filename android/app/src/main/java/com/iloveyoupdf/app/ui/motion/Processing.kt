package com.iloveyoupdf.app.ui.motion

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.LocalIlypDark

/** Lines of the little sheet: widths as a share of the text column. */
private val sheetLines = listOf(1f, 0.82f, 0.94f, 0.6f, 0.9f, 0.74f, 0.86f)

/**
 * A sheet being processed: a coral→red beam sweeps down the page and the lines it has passed turn
 * brand red. With animations removed the sheet is shown half processed, still.
 */
@Composable
fun SheetProcessing(label: String?, modifier: Modifier = Modifier, size: Dp = 72.dp, staticProgress: Float? = null) {
    val reduce = LocalReduceMotion.current
    val sweep = if (reduce || staticProgress != null) staticProgress ?: 0.5f else {
        val t = rememberInfiniteTransition(label = "sheet")
        t.animateFloat(0f, 1f, infiniteRepeatable(tween(1400, easing = FastOutSlowInEasing), RepeatMode.Restart), label = "sweep").value
    }
    val dark = LocalIlypDark.current
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Canvas(Modifier.size(size * 0.78f, size)) { drawSheet(sweep, dark) }
        if (label != null) Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawSheet(sweep: Float, dark: Boolean) {
    val w = size.width; val h = size.height
    val corner = CornerRadius(w * 0.08f)
    drawRoundRect(if (dark) Color(0xFF26314C) else Color.White, size = size, cornerRadius = corner)
    drawRoundRect(Brand.Red.copy(alpha = 0.25f), size = size, cornerRadius = corner, style = Stroke(1.5.dp.toPx()))
    // folded corner
    val fold = w * 0.22f
    val path = Path().apply { moveTo(w - fold, 0f); lineTo(w, fold); lineTo(w - fold, fold); close() }
    drawPath(path, Brand.Blush)
    val left = w * 0.16f; val top = h * 0.24f; val gap = (h * 0.62f) / sheetLines.size
    val beamY = top - gap + sweep * (h * 0.62f + gap)
    sheetLines.forEachIndexed { i, f ->
        val y = top + i * gap
        val done = y < beamY
        drawLine(
            if (done) Brand.Red else (if (dark) Color(0xFF3C4866) else Brand.Blush),
            Offset(left, y), Offset(left + (w * 0.68f) * f, y), strokeWidth = h * 0.035f, cap = StrokeCap.Round,
        )
    }
    // the beam
    drawRect(
        Brush.verticalGradient(listOf(Color.Transparent, Brand.Coral.copy(alpha = 0.35f), Brand.Red), startY = beamY - h * 0.16f, endY = beamY),
        topLeft = Offset(0f, beamY - h * 0.16f), size = Size(w, h * 0.16f),
    )
    drawLine(Brand.Red, Offset(0f, beamY), Offset(w, beamY), strokeWidth = 2.dp.toPx())
}

/**
 * Completion: a ring fills, then the check draws itself. With animations removed it appears whole.
 */
@Composable
fun DoneCheck(modifier: Modifier = Modifier, size: Dp = 56.dp, animate: Boolean = true) {
    val reduce = LocalReduceMotion.current
    val ring = remember { Animatable(if (reduce || !animate) 1f else 0f) }
    val check = remember { Animatable(if (reduce || !animate) 1f else 0f) }
    LaunchedEffect(Unit) {
        if (ring.value < 1f) {
            ring.animateTo(1f, tween(380, easing = FastOutSlowInEasing))
            check.animateTo(1f, tween(320, easing = LinearEasing))
        }
    }
    Canvas(modifier.size(size)) {
        val s = this.size.minDimension
        val c = Offset(s / 2, s / 2)
        drawCircle(Brand.Red.copy(alpha = 0.12f), radius = s / 2 * ring.value, center = c)
        drawArc(
            Brush.sweepGradient(listOf(Brand.Coral, Brand.Red, Brand.Coral), center = c),
            startAngle = -90f, sweepAngle = 360f * ring.value, useCenter = false,
            topLeft = Offset(s * 0.06f, s * 0.06f), size = Size(s * 0.88f, s * 0.88f), style = Stroke(s * 0.07f, cap = StrokeCap.Round),
        )
        val tick = Path().apply { moveTo(s * 0.3f, s * 0.52f); lineTo(s * 0.45f, s * 0.66f); lineTo(s * 0.71f, s * 0.38f) }
        val m = PathMeasure().apply { setPath(tick, false) }
        val part = Path()
        m.getSegment(0f, m.length * check.value, part, true)
        drawPath(part, Brand.Red, style = Stroke(s * 0.08f, cap = StrokeCap.Round))
    }
}
