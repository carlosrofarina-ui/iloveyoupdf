package com.iloveyoupdf.app.reader

import android.content.Context

enum class ReaderTheme { LIGHT, SEPIA, DARK }

/** Reading-mode look and read-aloud choices, kept on the phone only. */
data class ReaderPrefs(
    val fontSize: Int = 18,
    val lineSpacing: Float = 1.5f,
    val theme: ReaderTheme = ReaderTheme.LIGHT,
    val serif: Boolean = true,
    val showImages: Boolean = false,
    val rate: Float = 1f,
    val voice: String? = null,
) {
    companion object {
        const val MIN_FONT = 14
        const val MAX_FONT = 30
        private const val FILE = "reader_prefs"

        fun load(context: Context): ReaderPrefs {
            val p = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)
            return ReaderPrefs(
                fontSize = p.getInt("font", 18).coerceIn(MIN_FONT, MAX_FONT),
                lineSpacing = p.getFloat("spacing", 1.5f),
                theme = runCatching { ReaderTheme.valueOf(p.getString("theme", null) ?: "") }.getOrDefault(ReaderTheme.LIGHT),
                serif = p.getBoolean("serif", true),
                showImages = p.getBoolean("images", false),
                rate = p.getFloat("rate", 1f),
                voice = p.getString("voice", null),
            )
        }

        fun save(context: Context, prefs: ReaderPrefs) {
            context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit()
                .putInt("font", prefs.fontSize)
                .putFloat("spacing", prefs.lineSpacing)
                .putString("theme", prefs.theme.name)
                .putBoolean("serif", prefs.serif)
                .putBoolean("images", prefs.showImages)
                .putFloat("rate", prefs.rate)
                .putString("voice", prefs.voice)
                .apply()
        }
    }
}
