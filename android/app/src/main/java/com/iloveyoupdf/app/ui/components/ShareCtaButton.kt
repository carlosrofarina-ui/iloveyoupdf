package com.iloveyoupdf.app.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.ui.motion.LocalReduceMotion

/** Test tag of [ShareCtaButton]. */
const val ShareCtaTag = "share_cta"

/**
 * The app's primary "Share" call to action: a brand-gradient pill with icon and label.
 * Tap shares; [onLongClick] (optional) offers a secondary action such as "Open with".
 * Under ~120 dp of width it collapses to icon only (the label stays in semantics).
 * The gradient is #FF6B5B→#FF2D46 deepened so white text keeps AA contrast (≥4.5:1).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ShareCtaButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    label: String = stringResource(R.string.ilyp_ui_share),
    onLongClick: (() -> Unit)? = null,
    onLongClickLabel: String? = null,
    enabled: Boolean = true,
    fill: Boolean = false,
) {
    val reduce = LocalReduceMotion.current
    val haptics = LocalHapticFeedback.current
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed && !reduce) 0.95f else 1f, tween(if (reduce) 0 else 120), label = "shareCtaPress")
    val enter = remember { Animatable(if (reduce) 1f else 0f) }
    LaunchedEffect(reduce) { if (!reduce) enter.animateTo(1f, tween(260)) else enter.snapTo(1f) }
    val shape = RoundedCornerShape(50)

    BoxWithConstraints(modifier) {
        val compact = !fill && maxWidth < 120.dp
        Box(
            (if (fill) Modifier.fillMaxWidth().heightIn(min = 52.dp) else Modifier)
                .graphicsLayer {
                    val s = scale * (0.9f + 0.1f * enter.value)
                    scaleX = s; scaleY = s; alpha = enter.value
                }
                .shadow(if (enabled) 10.dp else 0.dp, shape, ambientColor = ShareCtaColors.Glow, spotColor = ShareCtaColors.Glow)
                .clip(shape)
                .background(if (enabled) ShareCtaColors.brush else Brush.linearGradient(listOf(Color.Gray, Color.Gray)))
                .combinedClickable(
                    interactionSource = interaction,
                    indication = ripple(color = Color.White),
                    enabled = enabled,
                    role = Role.Button,
                    onLongClickLabel = onLongClickLabel,
                    onLongClick = onLongClick?.let { lc -> { haptics.performHapticFeedback(HapticFeedbackType.LongPress); lc() } },
                    onClick = onClick,
                )
                .semantics { contentDescription = label }
                .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                .then(if (fill) Modifier.padding(horizontal = 16.dp) else Modifier.padding(horizontal = if (compact) 12.dp else 18.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Row(horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Share, null, Modifier.size(20.dp), tint = Color.White)
                if (!compact) {
                    Spacer(Modifier.width(8.dp))
                    Text(label, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

object ShareCtaColors {
    /** Brand coral/red deepened ~22% so white text clears 4.5:1 on both ends. */
    val Start = Color(0xFFCC4334)
    val End = Color(0xFFD01730)
    val Glow = Color(0xFFFF2D46)
    val brush: Brush get() = Brush.horizontalGradient(listOf(Start, End))
}
