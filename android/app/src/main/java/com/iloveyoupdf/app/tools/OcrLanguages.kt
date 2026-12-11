package com.iloveyoupdf.app.tools

import java.util.Locale

/**
 * The OCR languages the server has (docker-compose.yml, OCR_LANGS): Tesseract codes, in the order
 * shown. Names come from the system's own locale data, so they read right in pt-BR, es and en.
 */
object OcrLanguages {
    /** Tesseract code → BCP-47 tag. */
    private val tags = linkedMapOf(
        "por" to "pt", "eng" to "en", "spa" to "es", "fra" to "fr", "deu" to "de", "ita" to "it",
        "nld" to "nl", "rus" to "ru", "ukr" to "uk", "pol" to "pl", "tur" to "tr", "ara" to "ar",
        "hin" to "hi", "jpn" to "ja", "kor" to "ko", "chi_sim" to "zh-Hans", "chi_tra" to "zh-Hant",
    )

    val CODES: List<String> = tags.keys.toList()

    const val DEFAULT = "por"

    /** The language's name in [inLocale], capitalized ("Português", "Chinese (Traditional)"). */
    fun label(code: String, inLocale: Locale = Locale.getDefault()): String {
        val tag = tags[code] ?: return code
        val name = Locale.forLanguageTag(tag).getDisplayName(inLocale)
        return name.replaceFirstChar { if (it.isLowerCase()) it.titlecase(inLocale) else it.toString() }
    }

    /** The code that best matches the user's language, for a sensible first choice. */
    fun forLocale(locale: Locale): String =
        tags.entries.firstOrNull { (_, tag) -> Locale.forLanguageTag(tag).language == locale.language }?.key ?: DEFAULT
}
