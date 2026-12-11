package com.iloveyoupdf.app.ui.motion

import android.content.Context
import android.provider.Settings
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.iloveyoupdf.app.ui.Brand

/** True when the user turned animations off (Settings › Accessibility › Remove animations). */
fun reduceMotion(context: Context): Boolean = runCatching {
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
}.getOrDefault(false)

/** Provided by IlypTheme; screens read it instead of the system setting. */
val LocalReduceMotion = staticCompositionLocalOf { false }

@Composable
fun rememberReduceMotion(): Boolean {
    val context = LocalContext.current
    return remember(context) { reduceMotion(context) }
}

/** Maximum tilt, in degrees, of a card under the finger. */
internal const val TILT_DEGREES = 5f

/**
 * Tilt toward the press point: pressing the right edge leans the card right (y rotation),
 * pressing the top leans it back (x rotation). [x], [y] are 0..1 inside the card.
 */
internal fun tiltFor(x: Float, y: Float): Pair<Float, Float> {
    val cx = (x.coerceIn(0f, 1f) - 0.5f) * 2f
    val cy = (y.coerceIn(0f, 1f) - 0.5f) * 2f
    return (-cy * TILT_DEGREES + 0f) to (cx * TILT_DEGREES + 0f) // + 0f turns -0.0 into 0.0
}

/**
 * A pressable surface: sinks slightly and tilts toward the finger, then clicks with a light haptic.
 * With animations removed it is a plain click (haptic kept).
 */
fun Modifier.pressable(role: Role = Role.Button, onClick: () -> Unit): Modifier = composed {
    val reduce = LocalReduceMotion.current
    val haptics = LocalHapticFeedback.current
    var pressed by remember { mutableStateOf(false) }
    var tilt by remember { mutableStateOf(0f to 0f) }
    val scale by animateFloatAsState(if (pressed && !reduce) 0.97f else 1f, spring(stiffness = 700f), label = "pressScale")
    val rx by animateFloatAsState(if (pressed && !reduce) tilt.first else 0f, spring(stiffness = 500f), label = "tiltX")
    val ry by animateFloatAsState(if (pressed && !reduce) tilt.second else 0f, spring(stiffness = 500f), label = "tiltY")
    this
        .graphicsLayer {
            scaleX = scale; scaleY = scale
            rotationX = rx; rotationY = ry
            cameraDistance = 14f * density
        }
        .pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                tilt = tiltFor(down.position.x / size.width, down.position.y / size.height)
                pressed = true
                waitForUpOrCancellation()
                pressed = false
            }
        }
        .clickable(remember { MutableInteractionSource() }, indication = androidx.compose.material3.ripple(), role = role) {
            haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
            onClick()
        }
}

/**
 * Depth for cards: a soft brand-tinted shadow and a thin light sheen along the top edge, so cards read
 * as lifted paper rather than flat boxes. Lighter in dark mode, where shadows barely show.
 */
fun Modifier.depth(shape: Shape, dark: Boolean, elevation: Dp = 10.dp): Modifier = this
    .shadow(
        elevation = if (dark) elevation / 2 else elevation, shape = shape, clip = false,
        ambientColor = if (dark) Color.Black else Brand.Red.copy(alpha = 0.35f),
        spotColor = if (dark) Color.Black else Brand.Navy.copy(alpha = 0.30f),
    )

/** The sheen, drawn over a card's background (call after background). */
fun Modifier.sheen(dark: Boolean): Modifier = drawWithContent {
    drawContent()
    drawRect(
        Brush.verticalGradient(
            0f to Color.White.copy(alpha = if (dark) 0.06f else 0.55f),
            0.35f to Color.Transparent,
        ),
        topLeft = Offset.Zero, size = size,
    )
}

// ── shared elements between screens ──

@OptIn(ExperimentalSharedTransitionApi::class)
val LocalSharedTransitionScope = compositionLocalOf<SharedTransitionScope?> { null }
val LocalNavAnimatedScope = compositionLocalOf<AnimatedVisibilityScope?> { null }

/** Marks a shared element; no-op outside a SharedTransitionLayout or with animations removed. */
@OptIn(ExperimentalSharedTransitionApi::class)
fun Modifier.sharedHero(key: String): Modifier = composed {
    val shared = LocalSharedTransitionScope.current
    val anim = LocalNavAnimatedScope.current
    if (shared == null || anim == null || LocalReduceMotion.current) return@composed this
    with(shared) { this@composed.sharedBounds(rememberSharedContentState(key), anim) }
}
