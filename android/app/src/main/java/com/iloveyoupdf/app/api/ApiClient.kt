package com.iloveyoupdf.app.api

import com.iloveyoupdf.app.tools.Field
import com.iloveyoupdf.app.tools.Tool
import okhttp3.Call
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okio.BufferedSink
import okio.buffer
import okio.source
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.TimeUnit

/** A file to upload: its name, type, size (or -1) and a way to open it (called once). */
class UploadFile(
    val name: String,
    val mime: String,
    val size: Long,
    val open: () -> InputStream,
)

/** Error codes of the site's API (web/src/lib/proxy.ts), plus the client's own. */
enum class ApiError(val code: String) {
    UNKNOWN_TOOL("unknown_tool"), NO_FILE("no_file"), TOO_MANY_FILES("too_many_files"),
    TOO_LARGE("too_large"), BAD_TYPE("bad_type"), MISSING_FIELD("missing_field"),
    BAD_REQUEST("bad_request"), UPSTREAM("upstream"), UNAVAILABLE("unavailable"),
    MSG_MISSING_DATE("msg_missing_date"), NO_TABLES("no_tables"), NETWORK("network"), CANCELLED("cancelled");

    companion object {
        fun fromCode(code: String?): ApiError? = entries.firstOrNull { it.code == code }
    }
}

sealed interface ApiResult {
    /** The result, written to [file]; [fileName] from Content-Disposition (or a fallback). */
    data class Success(val file: File, val fileName: String, val mime: String) : ApiResult
    data class Failure(val error: ApiError, val httpStatus: Int = 0) : ApiResult
}

class ValidationException(val error: ApiError, val field: String? = null) : Exception(error.code)

/**
 * Client of the iloveyoupdf API: `POST {baseUrl}/api/tools/{toolId}`, multipart, files in
 * `fileInput` (repeated), options by field name; the answer is the result file, or JSON
 * `{"error": code}`.
 */
class ApiClient(
    baseUrl: String,
    private val http: OkHttpClient = defaultHttp(),
) {
    val baseUrl: String = normalizeBaseUrl(baseUrl)
        ?: throw IllegalArgumentException("Invalid base URL: $baseUrl")

    @Volatile private var current: Call? = null

    fun cancel() { current?.cancel() }

    fun toolUrl(toolId: String): String = "$baseUrl/api/tools/$toolId"

    /**
     * Builds the multipart body for [tool]: validates the file count and the required fields the
     * same way the server does, so the user hears about it before uploading.
     */
    fun buildBody(
        tool: Tool,
        files: List<UploadFile>,
        values: Map<String, String>,
        extraImage: UploadFile? = null,
        onProgress: (sent: Long, total: Long) -> Unit = { _, _ -> },
    ): RequestBody {
        if (files.size < tool.min) throw ValidationException(ApiError.NO_FILE)
        if (files.size > tool.max) throw ValidationException(ApiError.TOO_MANY_FILES)
        val builder = MultipartBody.Builder().setType(MultipartBody.FORM)
        for (f in files) builder.addFormDataPart("fileInput", f.name, streamBody(f))
        if (extraImage != null) builder.addFormDataPart("imageFile", extraImage.name, streamBody(extraImage))
        for (field in tool.fields) {
            val value = values[field.name] ?: defaultOf(field)
            when (field) {
                is Field.Select -> if (value !in field.choices) throw ValidationException(ApiError.BAD_REQUEST, field.name)
                is Field.Input -> {
                    if (field.required && value.isBlank()) throw ValidationException(ApiError.MISSING_FIELD, field.name)
                    if (field.kind == Field.Kind.NUMBER && value.isNotEmpty() && value.toDoubleOrNull() == null) {
                        throw ValidationException(ApiError.BAD_REQUEST, field.name)
                    }
                }
            }
            builder.addFormDataPart(field.name, value)
        }
        return ProgressBody(builder.build(), onProgress)
    }

    /** Uploads and writes the result into [outDir]. Blocking: call from a background thread. */
    fun run(
        tool: Tool,
        files: List<UploadFile>,
        values: Map<String, String>,
        outDir: File,
        extraImage: UploadFile? = null,
        onProgress: (sent: Long, total: Long) -> Unit = { _, _ -> },
    ): ApiResult = runRaw(tool.id, tool.out, buildBody(tool, files, values, extraImage, onProgress), outDir)

    fun runRaw(toolId: String, outExt: String, body: RequestBody, outDir: File): ApiResult =
        post(toolUrl(toolId), "iloveyoupdf-$toolId.$outExt", body, outDir)

    /** POST [body] to [path] of the API (e.g. "/api/translate-text") and keep the answer in [outDir]. */
    fun runPath(path: String, fallbackName: String, body: RequestBody, outDir: File): ApiResult =
        post("$baseUrl$path", fallbackName, body, outDir)

    private fun post(url: String, fallbackName: String, body: RequestBody, outDir: File): ApiResult {
        val request = okhttp3.Request.Builder().url(url).post(body).build()
        val call = http.newCall(request)
        current = call
        try {
            call.execute().use { res ->
                if (!res.isSuccessful) {
                    val code = errorCodeOf(res.body?.string().orEmpty())
                    val err = ApiError.fromCode(code) ?: when {
                        res.code == 413 -> ApiError.TOO_LARGE
                        res.code in 500..599 -> ApiError.UNAVAILABLE
                        else -> ApiError.UPSTREAM
                    }
                    return ApiResult.Failure(err, res.code)
                }
                val name = fileNameFrom(res.header("Content-Disposition")) ?: fallbackName
                val mime = res.header("Content-Type")?.substringBefore(';')?.trim() ?: "application/octet-stream"
                outDir.mkdirs()
                val out = File(outDir, safeName(name))
                val body = res.body ?: return ApiResult.Failure(ApiError.UPSTREAM, res.code)
                body.byteStream().use { input -> out.outputStream().use { input.copyTo(it) } }
                return ApiResult.Success(out, out.name, mime)
            }
        } catch (e: IOException) {
            return ApiResult.Failure(if (call.isCanceled()) ApiError.CANCELLED else ApiError.NETWORK)
        } finally {
            current = null
        }
    }

    private fun defaultOf(field: Field): String = when (field) {
        is Field.Select -> field.default
        is Field.Input -> field.default
    }

    private fun streamBody(f: UploadFile): RequestBody = object : RequestBody() {
        override fun contentType(): MediaType? = f.mime.toMediaTypeOrNull()
        override fun contentLength(): Long = f.size
        override fun writeTo(sink: BufferedSink) {
            f.open().source().use { sink.writeAll(it) }
        }
    }

    /** Wraps a body to report bytes written. */
    private class ProgressBody(
        private val delegate: RequestBody,
        private val onProgress: (Long, Long) -> Unit,
    ) : RequestBody() {
        override fun contentType() = delegate.contentType()
        override fun contentLength() = delegate.contentLength()
        override fun writeTo(sink: BufferedSink) {
            val total = contentLength()
            var sent = 0L
            val counting = object : okio.ForwardingSink(sink) {
                override fun write(source: okio.Buffer, byteCount: Long) {
                    super.write(source, byteCount)
                    sent += byteCount
                    onProgress(sent, total)
                }
            }.buffer()
            delegate.writeTo(counting)
            counting.flush()
        }
    }

    companion object {
        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(5, TimeUnit.MINUTES)
            // Office conversions and OCR take a while on the server
            .readTimeout(5, TimeUnit.MINUTES)
            .callTimeout(10, TimeUnit.MINUTES)
            .build()

        /** `http(s)://host[:port][/path]` without a trailing slash, or null if it isn't one. */
        fun normalizeBaseUrl(raw: String): String? {
            val trimmed = raw.trim().trimEnd('/')
            val url = trimmed.toHttpUrlOrNull() ?: return null
            if (url.scheme != "http" && url.scheme != "https") return null
            return trimmed
        }

        /** File name from a Content-Disposition header (filename* first, then filename). */
        fun fileNameFrom(header: String?): String? {
            if (header.isNullOrBlank()) return null
            Regex("filename\\*\\s*=\\s*(?:UTF-8|utf-8)''([^;]+)").find(header)?.let {
                return runCatching { java.net.URLDecoder.decode(it.groupValues[1].trim().trim('"'), "UTF-8") }.getOrNull()
            }
            Regex("filename\\s*=\\s*\"([^\"]+)\"").find(header)?.let { return it.groupValues[1] }
            Regex("filename\\s*=\\s*([^;]+)").find(header)?.let { return it.groupValues[1].trim() }
            return null
        }

        /** The `error` of the API's JSON error body (`{"error":"bad_type"}`), if any. */
        fun errorCodeOf(body: String): String? =
            Regex("\"error\"\\s*:\\s*\"([a-z_]+)\"").find(body)?.groupValues?.get(1)

        fun safeName(name: String): String =
            name.replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]"), "_").take(120).ifBlank { "result" }
    }
}
