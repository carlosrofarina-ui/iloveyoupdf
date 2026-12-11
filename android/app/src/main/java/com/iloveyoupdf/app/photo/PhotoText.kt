package com.iloveyoupdf.app.photo

import com.iloveyoupdf.app.api.ApiClient
import com.iloveyoupdf.app.api.ApiError
import com.iloveyoupdf.app.api.ApiResult
import com.kyant.ocrcore.OcrWord
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File

/** Text out of recognized words: words grouped into lines by vertical overlap, read left to right. */
object OcrText {
    fun lines(words: List<OcrWord>): String {
        val sorted = words.filter { it.text.isNotBlank() }.sortedBy { (it.top + it.bottom) / 2 }
        val lines = mutableListOf<MutableList<OcrWord>>()
        for (w in sorted) {
            val mid = (w.top + w.bottom) / 2
            val line = lines.lastOrNull()?.takeIf { l ->
                val top = l.minOf { it.top }; val bottom = l.maxOf { it.bottom }
                mid in top..bottom
            }
            if (line != null) line += w else lines += mutableListOf(w)
        }
        return lines.joinToString("\n") { l -> l.sortedBy { it.left }.joinToString(" ") { it.text } }
    }
}

/** What came back from the translate call. */
sealed interface TranslateOutcome {
    data class Translated(val text: String) : TranslateOutcome
    /** The server doesn't translate yet (it comes in the v2 bundle): show "coming soon". */
    data object ComingSoon : TranslateOutcome
    data class Failed(val error: ApiError) : TranslateOutcome
}

/**
 * `POST /api/translate-text`, JSON `{text, source, target}` → `{text, source, target}`. The server
 * (LibreTranslate on the site's machine) translates between Portuguese, English and Spanish.
 */
object TranslateApi {
    const val PATH = "/api/translate-text"

    /** Targets the server offers (web/src/lib/translate/libre.ts TRANSLATE_LANGS). */
    val TARGETS = listOf("pt", "en", "es")

    fun body(text: String, target: String, source: String = "auto"): okhttp3.RequestBody =
        kotlinx.serialization.json.buildJsonObject {
            put("text", kotlinx.serialization.json.JsonPrimitive(text))
            put("source", kotlinx.serialization.json.JsonPrimitive(source))
            put("target", kotlinx.serialization.json.JsonPrimitive(target))
        }.toString().toRequestBody("application/json; charset=utf-8".toMediaType())

    fun outcome(result: ApiResult): TranslateOutcome = when (result) {
        is ApiResult.Success -> TranslateOutcome.Translated(parse(result.file.readText(), result.mime))
        is ApiResult.Failure ->
            if (result.error == ApiError.UNKNOWN_TOOL || result.httpStatus == 404 || result.httpStatus == 501) TranslateOutcome.ComingSoon
            else TranslateOutcome.Failed(result.error)
    }

    internal fun parse(body: String, mime: String): String {
        if (!mime.contains("json")) return body.trim()
        val obj = runCatching { Json.parseToJsonElement(body) as JsonObject }.getOrNull() ?: return body.trim()
        val v = obj["text"] ?: obj["translatedText"] ?: obj["translation"] ?: return body.trim()
        return v.jsonPrimitive.content.trim()
    }

    /** Blocking: call from a background thread. */
    fun translate(client: ApiClient, text: String, target: String, outDir: File): TranslateOutcome =
        outcome(client.runPath(PATH, "translation.json", body(text, target), outDir))
}
