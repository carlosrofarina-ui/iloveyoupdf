package com.iloveyoupdf.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** The site's palette. */
object Brand {
    val Red = Color(0xFFFF2D46)
    val Coral = Color(0xFFFF6B5B)
    val Navy = Color(0xFF1B2539)
    val Blush = Color(0xFFFFE3E7)
    val Paper = Color(0xFFFFF7F8)
    val Night = Color(0xFF111827)
    val NightCard = Color(0xFF1B2539)
    val gradient: Brush get() = Brush.linearGradient(listOf(Coral, Red))
}

private val Light = lightColorScheme(
    primary = Brand.Red, onPrimary = Color.White,
    primaryContainer = Brand.Blush, onPrimaryContainer = Color(0xFF8A0A1C),
    secondary = Brand.Navy, onSecondary = Color.White,
    secondaryContainer = Color(0xFFE6E9F0), onSecondaryContainer = Brand.Navy,
    tertiary = Brand.Coral,
    background = Brand.Paper, onBackground = Brand.Navy,
    surface = Color.White, onSurface = Brand.Navy,
    surfaceVariant = Color(0xFFF7EBED), onSurfaceVariant = Color(0xFF5B6274),
    outline = Color(0xFFE3D4D7), outlineVariant = Color(0xFFF0E3E5),
    error = Color(0xFFC62828),
)

private val Dark = darkColorScheme(
    primary = Color(0xFFFF5A6C), onPrimary = Color.White,
    primaryContainer = Color(0xFF5A1320), onPrimaryContainer = Brand.Blush,
    secondary = Color(0xFFC9D0E0), onSecondary = Brand.Navy,
    secondaryContainer = Color(0xFF2A3550), onSecondaryContainer = Color(0xFFE6E9F0),
    tertiary = Brand.Coral,
    background = Brand.Night, onBackground = Color(0xFFF3F4F8),
    surface = Brand.NightCard, onSurface = Color(0xFFF3F4F8),
    surfaceVariant = Color(0xFF232E47), onSurfaceVariant = Color(0xFFB3BACB),
    outline = Color(0xFF34405C), outlineVariant = Color(0xFF2A3550),
    error = Color(0xFFFF8A80),
)

private val Type = Typography(
    headlineMedium = TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 27.sp, lineHeight = 32.sp, letterSpacing = (-0.6).sp),
    titleLarge = TextStyle(fontWeight = FontWeight.Bold, fontSize = 21.sp, lineHeight = 26.sp, letterSpacing = (-0.3).sp),
    titleSmall = TextStyle(fontWeight = FontWeight.Bold, fontSize = 15.sp, lineHeight = 19.sp),
    labelMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 13.sp, letterSpacing = 0.1.sp),
    titleMedium = TextStyle(fontWeight = FontWeight.Bold, fontSize = 17.sp, lineHeight = 22.sp, letterSpacing = (-0.2).sp),
    bodySmall = TextStyle(fontSize = 12.5.sp, lineHeight = 16.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
)

val LocalIlypDark = staticCompositionLocalOf { false }

@Composable
fun IlypTheme(dark: Boolean, content: @Composable () -> Unit) {
    androidx.compose.runtime.CompositionLocalProvider(
        LocalIlypDark provides dark,
        com.iloveyoupdf.app.ui.motion.LocalReduceMotion provides com.iloveyoupdf.app.ui.motion.rememberReduceMotion(),
    ) {
        MaterialTheme(colorScheme = if (dark) Dark else Light, typography = Type, content = content)
    }
}
