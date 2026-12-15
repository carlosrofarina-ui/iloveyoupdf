package com.iloveyoupdf.app.reader

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns

/**
 * On-device storage of bookmarks and last reading position per document (SharedPreferences,
 * private to the app; nothing leaves the phone). Keys come from [ReaderMarks.docKey].
 */
class ReaderMarksStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("ilyp_reader_marks", Context.MODE_PRIVATE)

    fun position(key: String): ReadingPosition? = ReaderMarks.decodePosition(prefs.getString("pos:$key", null))

    fun savePosition(key: String, position: ReadingPosition) {
        prefs.edit().putString("pos:$key", ReaderMarks.encodePosition(position)).apply()
    }

    fun bookmarks(key: String): Set<Int> = ReaderMarks.decodeBookmarks(prefs.getString("bm:$key", null))

    fun saveBookmarks(key: String, pages: Set<Int>) {
        prefs.edit().apply {
            if (pages.isEmpty()) remove("bm:$key") else putString("bm:$key", ReaderMarks.encodeBookmarks(pages))
        }.apply()
    }

    companion object {
        private const val SAMPLE_BYTES = 64 * 1024

        /** Computes the stable key for [uri]. Blocking I/O: call off the main thread. */
        fun keyFor(context: Context, uri: Uri): String {
            val cr = context.contentResolver
            val persisted = runCatching { cr.persistedUriPermissions.any { it.uri == uri } }.getOrDefault(false)
            if (persisted) return ReaderMarks.docKey(uri.toString(), true, null, 0, null)
            var name: String? = null
            var size = -1L
            runCatching {
                cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        name = c.getString(0)
                        if (!c.isNull(1)) size = c.getLong(1)
                    }
                }
            }
            val sample = runCatching {
                cr.openInputStream(uri)?.use { input ->
                    val buf = ByteArray(SAMPLE_BYTES)
                    var n = 0
                    while (n < buf.size) {
                        val r = input.read(buf, n, buf.size - n)
                        if (r < 0) break
                        n += r
                    }
                    buf.copyOf(n)
                }
            }.getOrNull()
            return ReaderMarks.docKey(uri.toString(), false, sample, size, name)
        }
    }
}
