package com.iloveyoupdf.app.photo

import com.iloveyoupdf.app.api.ApiClient
import com.iloveyoupdf.app.api.ApiError
import com.iloveyoupdf.app.api.ApiResult
import com.kyant.ocrcore.OcrWord
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MultipartBody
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
 * `POST /api/tools/translate`, multipart: `text`, `target` (BCP-47, e.g. "en"), `source` ("auto" or a
 * code). The answer may be JSON (`{"text": …}` or `{"translatedText": …}`) or plain text.
 */
object TranslateApi {
    const val TOOL = "translate"

    /** Targets offered, BCP-47 tags. */
    val TARGETS = listOf("pt", "en", "es", "fr", "de", "it", "nl", "ru", "uk", "pl", "tr", "ar", "hi", "ja", "ko", "zh-Hans", "zh-Hant")

    fun body(text: String, target: String, source: String = "auto"): MultipartBody = MultipartBody.Builder()
        .setType(MultipartBody.FORM)
        .addFormDataPart("text", text)
        .addFormDataPart("target", target)
        .addFormDataPart("source", source)
        .build()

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
        outcome(client.runRaw(TOOL, "txt", body(text, target), outDir))
}
