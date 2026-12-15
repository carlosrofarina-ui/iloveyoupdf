package com.iloveyoupdf.app.relaysend

import com.iloveyoupdf.app.api.UploadFile
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import okio.source
import java.io.IOException
import java.util.concurrent.TimeUnit

/** How a send ended. */
sealed interface SendResult {
    data class Sent(val count: Int) : SendResult
    /** The code is wrong, or the page on the computer expired / was closed (15 min). */
    data object NotFound : SendResult
    data class TooLarge(val name: String) : SendResult
    data class BadType(val name: String) : SendResult
    data object TooManyFiles : SendResult
    data object Busy : SendResult
    data object Network : SendResult
}

/**
 * Sends files to the computer through the site's relay, exactly as the site's phone page does
 * (RelayFileSend.tsx): `POST {server}/api/relay/{code}`, multipart field `file`, one file per
 * request. The server's rules are untouched: the code is single-session and random, it expires
 * after 15 minutes, size/type/count limits are checked there (and only mirrored here to fail early).
 * Before uploading, `GET {server}/api/relay/{code}` finds which configured server holds the session.
 */
class RelaySender(private val http: OkHttpClient = defaultHttp()) {

    /** The first of [target]'s servers that knows the code; null if none does (or none answers). */
    fun locate(target: RelayTarget): Pair<String?, Boolean> {
        var reachedAny = false
        for (server in target.servers) {
            val req = Request.Builder().url("${server.trimEnd('/')}/api/relay/${target.code}").get().build()
            try {
                http.newCall(req).execute().use { r ->
                    reachedAny = true
                    if (r.isSuccessful) return server to true
                }
            } catch (_: IOException) {
            } catch (_: IllegalArgumentException) {
            }
        }
        return null to reachedAny
    }

    fun send(target: RelayTarget, files: List<UploadFile>, onFileSent: (Int) -> Unit = {}): SendResult {
        if (!RelayLink.isCode(target.code)) return SendResult.NotFound
        files.firstOrNull { !allowedMime(it.mime) }?.let { return SendResult.BadType(it.name) }
        files.firstOrNull { it.size > MAX_FILE_BYTES }?.let { return SendResult.TooLarge(it.name) }
        if (files.size > MAX_FILES) return SendResult.TooManyFiles
        val (server, reached) = locate(target)
        if (server == null) return if (reached) SendResult.NotFound else SendResult.Network
        val url = "${server.trimEnd('/')}/api/relay/${target.code}"
        files.forEachIndexed { i, f ->
            val body = MultipartBody.Builder().setType(MultipartBody.FORM)
                .addFormDataPart("file", safeName(f.name), stream(f)).build()
            val status = try {
                http.newCall(Request.Builder().url(url).post(body).build()).execute().use { it.code }
            } catch (_: IOException) {
                return SendResult.Network
            }
            when (status) {
                201, 200 -> onFileSent(i + 1)
                404 -> return SendResult.NotFound
                413 -> return SendResult.TooLarge(f.name)
                415 -> return SendResult.BadType(f.name)
                400 -> return SendResult.TooManyFiles
                503 -> return SendResult.Busy
                else -> return SendResult.Network
            }
        }
        return SendResult.Sent(files.size)
    }

    private fun stream(f: UploadFile): RequestBody = object : RequestBody() {
        override fun contentType(): MediaType? = f.mime.toMediaTypeOrNull()
        override fun contentLength(): Long = f.size
        override fun writeTo(sink: BufferedSink) { f.open().source().use { sink.writeAll(it) } }
    }

    companion object {
        /** Mirrors web/src/lib/relay/store.ts (ALLOWED, MAX_FILES, default 50 MB). */
        const val MAX_FILES = 20
        const val MAX_FILE_BYTES = 50L * 1024 * 1024
        private val ALLOWED = Regex("^(application/pdf|image/(jpeg|png|webp|heic|heif)|application/zip)$")

        fun allowedMime(mime: String) = ALLOWED.matches(mime.lowercase())

        /** No path separators, quotes or control characters (the server cleans names the same way). */
        fun safeName(name: String) = name.replace(Regex("[\\\\/\\u0000-\\u001f\"]"), "_").take(120).ifBlank { "arquivo" }

        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(5, TimeUnit.MINUTES)
            .readTimeout(1, TimeUnit.MINUTES)
            .build()
    }
}
