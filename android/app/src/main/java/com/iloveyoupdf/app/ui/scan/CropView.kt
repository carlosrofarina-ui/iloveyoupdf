package com.iloveyoupdf.app.ui.scan

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.scan.CropGeometry
import com.iloveyoupdf.app.scan.CropGeometry.Grab
import com.iloveyoupdf.app.scan.Pt
import com.iloveyoupdf.app.scan.Quad
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.motion.LocalReduceMotion
import kotlin.math.atan2
import kotlin.math.roundToInt

/** Room around the page so a corner on the photo's edge still has a full touch target. */
private val MARGIN = 26.dp
/** Half of the 48 dp touch target. */
private val TOUCH_RADIUS = 24.dp
private const val MAX_ZOOM = 5f
private const val LOUPE_ZOOM = 2.5f
/** One TalkBack nudge, as a share of the image. */
private const val NUDGE = 0.02f

/**
 * The page with its crop outline, filling the space it is given.
 *
 * One finger: the nearest corner (48 dp target) or side handle, or the inside to move the whole
 * outline; a loupe shows the point under the finger. Two fingers: pinch to zoom and pan (one
 * finger pans too while zoomed, outside the outline). Corners stay inside the image and the
 * outline can never fold. TalkBack: each corner is a node with move actions.
 */
@Composable
internal fun CropView(
    image: ImageBitmap,
    crop: Quad,
    rotation: Int,
    rect: Boolean,
    onCrop: (Quad) -> Unit,
    modifier: Modifier = Modifier,
) {
    val w = image.width; val h = image.height
    val reduceMotion = LocalReduceMotion.current
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current
    val area = stringResource(R.string.ilyp_scan_crop_area)
    var zoom by remember { mutableFloatStateOf(1f) }
    var pan by remember { mutableStateOf(Offset.Zero) }
    var viewport by remember { mutableStateOf(IntSize.Zero) }
    var box by remember { mutableStateOf(IntSize.Zero) }
    var grab by remember { mutableStateOf<Grab?>(null) }
    val current by rememberUpdatedState(crop)
    val rectNow by rememberUpdatedState(rect)
    val zoomNow by rememberUpdatedState(zoom)
    val grown by animateFloatAsState(if (grab != null) 1f else 0f, if (reduceMotion) snap() else tween(140), label = "grab")

    fun clampPan(p: Offset, z: Float): Offset {
        val mx = viewport.width * (z - 1f) / 2f; val my = viewport.height * (z - 1f) / 2f
        return Offset(p.x.coerceIn(-mx, mx), p.y.coerceIn(-my, my))
    }

    Box(
        modifier.clipToBounds().onSizeChanged { viewport = it }
            // two fingers (or one finger on empty space while zoomed): zoom and pan the view
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    do {
                        val event = awaitPointerEvent()
                        val pressed = event.changes.count { it.pressed }
                        if (event.changes.none { it.isConsumed } && (pressed >= 2 || zoom > 1f)) {
                            val z = (zoom * event.calculateZoom()).coerceIn(1f, MAX_ZOOM)
                            val c = event.calculateCentroid(useCurrent = true) - Offset(viewport.width / 2f, viewport.height / 2f)
                            val k = z / zoom
                            pan = if (z == 1f) Offset.Zero else clampPan(c - (c - pan) * k + event.calculatePan(), z)
                            zoom = z
                            event.changes.forEach { it.consume() }
                        }
                    } while (event.changes.any { it.pressed })
                }
            }
            .semantics { contentDescription = area },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .graphicsLayer {
                    scaleX = zoom; scaleY = zoom; translationX = pan.x; translationY = pan.y
                }
                .graphicsLayer {
                    rotationZ = rotation.toFloat()
                    // a quarter turn swaps width and height: shrink so the turned page still fits
                    val s = if (rotation % 180 != 0) minOf(w.toFloat() / h, h.toFloat() / w) else 1f
                    scaleX = s; scaleY = s
                }
                // one finger: corners, sides, or the whole outline
                .pointerInput(Unit) {
                    val m = MARGIN.toPx()
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        val bw = box.width.toFloat(); val bh = box.height.toFloat()
                        if (bw <= 0f || bh <= 0f) return@awaitEachGesture
                        val start = down.position - Offset(m, m)
                        val g = CropGeometry.grab(current, Pt(start.x, start.y), bw, bh, TOUCH_RADIUS.toPx() / zoomNow)
                        if (g == Grab.None) return@awaitEachGesture
                        down.consume()
                        grab = g
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        val startQuad = current
                        val startCorner = (g as? Grab.Corner)?.let { startQuad.points[it.index] }
                        while (true) {
                            val event = awaitPointerEvent()
                            if (event.changes.count { it.pressed } > 1) break // a pinch takes over
                            val ch = event.changes.first()
                            if (!ch.pressed) break
                            val p = ch.position - Offset(m, m)
                            val d = Pt((p.x - start.x) / bw, (p.y - start.y) / bh)
                            val next = when (g) {
                                is Grab.Corner -> CropGeometry.dragCorner(current, g.index, Pt(startCorner!!.x + d.x, startCorner.y + d.y), rectNow)
                                is Grab.Edge -> CropGeometry.dragEdge(startQuad, g.index, d, rectNow)
                                else -> CropGeometry.translate(startQuad, d)
                            }
                            if (next != current) onCrop(next)
                            ch.consume()
                        }
                        grab = null
                    }
                }
                .padding(MARGIN),
        ) {
            Box(Modifier.aspectRatio(w.toFloat() / h).onSizeChanged { box = it }) {
                Image(image, null, Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds)
                Canvas(Modifier.fillMaxSize()) {
                    drawCrop(crop, grab, grown, 1f / zoom)
                    val g = grab
                    val focus = when (g) {
                        is Grab.Corner -> crop.points[g.index]
                        is Grab.Edge -> CropGeometry.edgeMid(crop, g.index)
                        else -> null
                    }
                    if (focus != null) drawLoupe(image, crop, focus, 1f / zoom)
                }
                CornerNodes(crop, box, density.run { TOUCH_RADIUS.toPx() }) { i, dx, dy ->
                    val p = crop.points[i]
                    onCrop(CropGeometry.dragCorner(crop, i, Pt(p.x + dx, p.y + dy), rect))
                }
            }
        }
        if (zoom > 1.01f) {
            Text(
                "${(zoom * 10).roundToInt() / 10f}×",
                color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.align(Alignment.TopEnd).padding(10.dp)
                    .clip(RoundedCornerShape(12.dp)).background(Color.Black.copy(alpha = 0.55f))
                    .clickable { zoom = 1f; pan = Offset.Zero }.padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
    }
}

/** Invisible 48 dp nodes on the corners, for TalkBack: name + "move up / down / left / right". */
@Composable
private fun CornerNodes(crop: Quad, box: IntSize, radius: Float, onNudge: (Int, Float, Float) -> Unit) {
    if (box.width == 0) return
    val names = listOf(R.string.ilyp_scan_crop_c0, R.string.ilyp_scan_crop_c1, R.string.ilyp_scan_crop_c2, R.string.ilyp_scan_crop_c3).map { stringResource(it) }
    val up = stringResource(R.string.ilyp_scan_crop_up); val down = stringResource(R.string.ilyp_scan_crop_down)
    val left = stringResource(R.string.ilyp_scan_crop_left); val right = stringResource(R.string.ilyp_scan_crop_right)
    val size = with(LocalDensity.current) { (radius * 2).toDp() }
    crop.points.forEachIndexed { i, p ->
        Box(
            Modifier
                .offset { IntOffset((p.x * box.width - radius).roundToInt(), (p.y * box.height - radius).roundToInt()) }
                .size(size)
                .semantics {
                    contentDescription = names[i]
                    stateDescription = "${(p.x * 100).roundToInt()}%, ${(p.y * 100).roundToInt()}%"
                    customActions = listOf(
                        CustomAccessibilityAction(up) { onNudge(i, 0f, -NUDGE); true },
                        CustomAccessibilityAction(down) { onNudge(i, 0f, NUDGE); true },
                        CustomAccessibilityAction(left) { onNudge(i, -NUDGE, 0f); true },
                        CustomAccessibilityAction(right) { onNudge(i, NUDGE, 0f); true },
                    )
                },
        )
    }
}

/** Shade outside the crop, the outline, corner rings and side pills; sizes stay constant on zoom. */
private fun DrawScope.drawCrop(crop: Quad, grab: Grab?, grown: Float, k: Float) {
    val pts = crop.points.map { Offset(it.x * size.width, it.y * size.height) }
    val outline = Path().apply { moveTo(pts[0].x, pts[0].y); pts.drop(1).forEach { lineTo(it.x, it.y) }; close() }
    val shade = Path().apply {
        addRect(Rect(-size.width, -size.height, size.width * 2, size.height * 2))
        addPath(outline)
        fillType = PathFillType.EvenOdd
    }
    drawPath(shade, Color.Black.copy(alpha = if (grab != null) 0.62f else 0.5f))
    drawPath(outline, Color.White.copy(alpha = 0.9f), style = Stroke(3.5.dp.toPx() * k))
    drawPath(outline, Brand.Red, style = Stroke(2.dp.toPx() * k))
    // side handles: short pills along each side
    for (i in 0..3) {
        val a = pts[i]; val b = pts[(i + 1) % 4]
        val mid = Offset((a.x + b.x) / 2, (a.y + b.y) / 2)
        val active = grab == Grab.Edge(i) || grab == Grab.Body
        val len = (if (active) 30.dp else 24.dp).toPx() * k; val th = 8.dp.toPx() * k
        val angle = Math.toDegrees(atan2((b.y - a.y).toDouble(), (b.x - a.x).toDouble())).toFloat()
        rotate(angle, mid) {
            val tl = Offset(mid.x - len / 2, mid.y - th / 2)
            drawRoundRect(Color.White, tl, Size(len, th), CornerRadius(th / 2))
            drawRoundRect(Brand.Red, tl, Size(len, th), CornerRadius(th / 2), style = Stroke(2.dp.toPx() * k))
        }
    }
    pts.forEachIndexed { i, p ->
        val active = grab == Grab.Corner(i)
        val r = (10.dp.toPx() + if (active) 4.dp.toPx() * grown else 0f) * k
        if (active) drawCircle(Brand.Red.copy(alpha = 0.22f * grown), TOUCH_RADIUS.toPx() * k, p)
        drawCircle(Color.White, r, p)
        drawCircle(Brand.Red, r, p, style = Stroke(3.dp.toPx() * k))
    }
}

/**
 * A magnified circle of the photo around [focus] with a crosshair, placed in the top corner away
 * from the finger so the finger never covers what it is placing.
 */
private fun DrawScope.drawLoupe(image: ImageBitmap, crop: Quad, focus: Pt, k: Float) {
    val r = 58.dp.toPx() * k
    val gap = 12.dp.toPx() * k
    val f = Offset(focus.x * size.width, focus.y * size.height)
    val onLeft = focus.x > 0.5f
    val nearTop = focus.y < 0.35f
    val c = Offset(
        if (onLeft) gap + r else size.width - gap - r,
        if (nearTop) size.height - gap - r else gap + r,
    )
    val circle = Path().apply { addOval(Rect(c, r)) }
    drawCircle(Color.Black.copy(alpha = 0.3f), r + 3.dp.toPx() * k, c + Offset(0f, 2.dp.toPx() * k))
    clipPath(circle) {
        drawRect(Brand.Night, Offset(c.x - r, c.y - r), Size(r * 2, r * 2))
        withTransform({
            translate(c.x - f.x * LOUPE_ZOOM, c.y - f.y * LOUPE_ZOOM)
            scale(LOUPE_ZOOM, LOUPE_ZOOM, Offset.Zero)
        }) {
            drawImage(image, dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()))
            val pts = crop.points.map { Offset(it.x * size.width, it.y * size.height) }
            val outline = Path().apply { moveTo(pts[0].x, pts[0].y); pts.drop(1).forEach { lineTo(it.x, it.y) }; close() }
            drawPath(outline, Brand.Red, style = Stroke(1.5.dp.toPx() * k / LOUPE_ZOOM))
        }
        val arm = 9.dp.toPx() * k; val sw = 1.5.dp.toPx() * k
        drawLine(Color.White, c - Offset(arm, 0f), c + Offset(arm, 0f), sw * 2.2f)
        drawLine(Color.White, c - Offset(0f, arm), c + Offset(0f, arm), sw * 2.2f)
        drawLine(Brand.Red, c - Offset(arm, 0f), c + Offset(arm, 0f), sw)
        drawLine(Brand.Red, c - Offset(0f, arm), c + Offset(0f, arm), sw)
    }
    drawCircle(Color.White, r, c, style = Stroke(3.dp.toPx() * k))
    drawCircle(Brand.Red, r + 1.5.dp.toPx() * k, c, style = Stroke(1.dp.toPx() * k))
}
