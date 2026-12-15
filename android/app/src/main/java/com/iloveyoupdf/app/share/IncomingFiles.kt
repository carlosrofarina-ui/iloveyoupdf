package com.iloveyoupdf.app.share

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException

/** Why an incoming file was refused. */
enum class IncomingProblem { UNSUPPORTED_TYPE, TOO_LARGE, NO_PERMISSION, UNREADABLE }

/** The outcome of receiving files from another app. */
data class IncomingResult(val files: List<SharedFile>, val problems: List<Pair<String, IncomingProblem>>)

/**
 * Files received through Share / "Abrir com". The grant on a received URI is temporary (it ends
 * with the receiving activity), so each file is copied into the app cache and the tools read the
 * copy through our own FileProvider. No persistable permission is ever taken.
 */
object IncomingFiles {
    /** 200 MB: the same ceiling as the site's uploads; bigger files are refused up front. */
    const val MAX_BYTES: Long = 200L * 1024 * 1024
    const val CACHE_DIR = "incoming"

    /** PDFs and images only. Pure: decides from the name / MIME / size, for unit tests. */
    fun check(name: String, mime: String?, sizeBytes: Long, maxBytes: Long = MAX_BYTES): IncomingProblem? {
        val ext = SharedFile(name, mime, "").extension
        val m = mime?.lowercase().orEmpty()
        val typeOk = m == "application/pdf" || m.startsWith("image/") ||
            ext == "pdf" || ext in setOf("jpg", "jpeg", "png", "webp", "gif", "bmp", "heic")
        if (!typeOk) return IncomingProblem.UNSUPPORTED_TYPE
        if (sizeBytes > maxBytes) return IncomingProblem.TOO_LARGE
        return null
    }

    /** A safe cache file name: no path separators, keeps the extension, unique by [index]. */
    fun cacheName(index: Int, name: String, extension: String): String {
        val base = name.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[^\\p{L}\\p{N}._ -]"), "_").trim().ifEmpty { "file" }.take(80)
        val withExt = if (base.substringAfterLast('.', "").isEmpty() && extension.isNotEmpty()) "$base.$extension" else base
        return "${index}_$withExt"
    }

    /** Copies [uris] into the cache (call off the main thread). */
    fun import(context: Context, uris: List<Uri>, fallbackMime: String?): IncomingResult {
        val dir = File(context.cacheDir, CACHE_DIR).apply { deleteRecursively(); mkdirs() }
        val ok = mutableListOf<SharedFile>()
        val problems = mutableListOf<Pair<String, IncomingProblem>>()
        uris.forEachIndexed { i, uri ->
            var name = uri.lastPathSegment ?: "file"
            try {
                var size = -1L
                context.contentResolver.query(uri, null, null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { c.getString(it) }?.let { name = it }
                        c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !c.isNull(it) }?.let { size = c.getLong(it) }
                    }
                }
                val mime = context.contentResolver.getType(uri) ?: fallbackMime
                check(name, mime, size)?.let { problems += name to it; return@forEachIndexed }
                val shared = SharedFile(name, mime, "")
                val out = File(dir, cacheName(i, name, shared.extension))
                val input = context.contentResolver.openInputStream(uri) ?: throw IOException("no stream")
                var tooLarge = false
                input.use { inp ->
                    out.outputStream().use { o ->
                        val buf = ByteArray(64 * 1024); var total = 0L
                        while (true) {
                            val n = inp.read(buf); if (n < 0) break
                            total += n
                            if (total > MAX_BYTES) { tooLarge = true; break }
                            o.write(buf, 0, n)
                        }
                    }
                }
                if (tooLarge) { out.delete(); problems += name to IncomingProblem.TOO_LARGE; return@forEachIndexed }
                val local = FileProvider.getUriForFile(context, "${context.packageName}.provider", out)
                ok += SharedFile(name, mime, local.toString())
            } catch (_: SecurityException) {
                problems += name to IncomingProblem.NO_PERMISSION
            } catch (_: Exception) {
                problems += name to IncomingProblem.UNREADABLE
            }
        }
        return IncomingResult(ok, problems)
    }
}
