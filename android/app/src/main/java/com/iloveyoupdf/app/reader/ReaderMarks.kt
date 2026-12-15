package com.iloveyoupdf.app.reader

import java.security.MessageDigest

/** Where the reader was in a document: zero-based [page] and zoom [zoom] (1 = fit width). */
data class ReadingPosition(val page: Int, val zoom: Float = 1f)

/** One entry of the PDF's own table of contents (outline), flattened with its [depth]. */
data class OutlineEntry(val title: String, val pageIndex: Int, val depth: Int)

/**
 * Pure logic behind "Marcadores" and "Continuar de onde parei": the stable document key, the
 * (de)serialisation kept in SharedPreferences, and the rules for toggling marks and offering a
 * resume. No Android types, so it is unit-tested on the JVM.
 */
object ReaderMarks {

    /**
     * A key that survives reopening the same document:
     * - a persisted SAF/Document URI is stable, so it is the key (`u:` + sha256 of the URI);
     * - otherwise (share intents, cache copies) the URI changes every time, so the key is a hash of
     *   the content sample + byte size + display name (`c:` + sha256).
     */
    fun docKey(uri: String, uriPersisted: Boolean, contentSample: ByteArray?, size: Long, name: String?): String =
        if (uriPersisted || contentSample == null) "u:" + sha256(uri.toByteArray())
        else "c:" + sha256(contentSample + "|$size|${name.orEmpty()}".toByteArray())

    fun encodePosition(p: ReadingPosition): String = "${p.page}|${p.zoom}"

    fun decodePosition(raw: String?): ReadingPosition? {
        val parts = raw?.split('|') ?: return null
        val page = parts.getOrNull(0)?.toIntOrNull() ?: return null
        val zoom = parts.getOrNull(1)?.toFloatOrNull()?.takeIf { it.isFinite() && it > 0f } ?: 1f
        return if (page < 0) null else ReadingPosition(page, zoom)
    }

    fun encodeBookmarks(pages: Set<Int>): String = pages.filter { it >= 0 }.sorted().joinToString(",")

    fun decodeBookmarks(raw: String?): Set<Int> =
        raw.orEmpty().split(',').mapNotNull { it.trim().toIntOrNull() }.filter { it >= 0 }.toSortedSet()

    fun toggle(pages: Set<Int>, page: Int): Set<Int> =
        if (page in pages) (pages - page).toSortedSet() else (pages + page).toSortedSet()

    /** Bookmarks that still exist in a document of [pageCount] pages, in order. */
    fun visible(pages: Set<Int>, pageCount: Int): List<Int> = pages.filter { it in 0 until pageCount }.sorted()

    /**
     * The page to offer with "Continuar na página N", or null. Offered only when the saved page is
     * past the first one, still exists, and is not where the reader already landed.
     */
    fun resumeOffer(saved: ReadingPosition?, pageCount: Int, landedOn: Int): Int? {
        val p = saved?.page ?: return null
        return if (p in 1 until pageCount && p != landedOn) p else null
    }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }.take(32)
}
