package com.iloveyoupdf.app.clean

/** Max share of ink pixels for a page to still count as blank (same values as the site). */
enum class Sensitivity(val maxInk: Double) { LOW(0.0005), MEDIUM(0.002), HIGH(0.008) }

/** A bookmark: title, depth (1 = top) and 0-based page. */
data class Mark(val title: String, val level: Int, val page: Int)
/** A part of the document, 0-based inclusive pages; title null = pages before the first bookmark. */
data class Chapter(val title: String?, val start: Int, val end: Int)

/** Pure logic of the clean/split tools; mirrors the site (web/src/lib/clean). */
object CleanLogic {
    /** Share of ink pixels (ARGB): darker than the paper by 48, 4% margin ignored, isolated specks dropped. */
    fun inkRatio(argb: IntArray, w: Int, h: Int): Double {
        val lum = IntArray(w * h)
        val hist = IntArray(256)
        for (i in 0 until w * h) {
            val c = argb[i]
            val a = ((c ushr 24) and 0xFF) / 255.0
            val l = 0.299 * ((c shr 16) and 0xFF) + 0.587 * ((c shr 8) and 0xFF) + 0.114 * (c and 0xFF)
            val v = Math.round(l * a + 255 * (1 - a)).toInt().coerceIn(0, 255)
            lum[i] = v; hist[v]++
        }
        var acc = 0; var paper = 255
        for (v in 0..255) { acc += hist[v]; if (acc >= w * h * 0.9) { paper = v; break } }
        val cut = paper - 48
        val mx = Math.ceil(w * 0.04).toInt(); val my = Math.ceil(h * 0.04).toInt()
        fun ink(x: Int, y: Int) = lum[y * w + x] < cut
        var count = 0; var area = 0
        for (y in my until h - my) for (x in mx until w - mx) {
            area++
            if (!ink(x, y)) continue
            var near = false
            loop@ for (dy in -1..1) for (dx in -1..1) if ((dx != 0 || dy != 0) && ink(x + dx, y + dy)) { near = true; break@loop }
            if (near) count++
        }
        return if (area == 0) 0.0 else count.toDouble() / area
    }

    fun isBlank(ratio: Double, textChars: Int, level: Sensitivity) = textChars < 3 && ratio <= level.maxInk

    fun normText(s: String) = s.replace(Regex("\\s+"), " ").trim().lowercase()

    /** Difference hash of a 9×8 grayscale thumbnail (row-major). */
    fun dHash(gray: IntArray): Long {
        var h = 0L
        for (y in 0 until 8) for (x in 0 until 8) h = (h shl 1) or (if (gray[y * 9 + x] > gray[y * 9 + x + 1]) 1L else 0L)
        return h
    }

    const val MIN_TEXT = 20
    const val MAX_DISTANCE = 4

    /** Groups (2+ pages) of duplicates from (text, hash) per page. */
    fun duplicateGroups(pages: List<Pair<String, Long>>): List<List<Int>> {
        val norm = pages.map { normText(it.first) }
        val used = HashSet<Int>()
        val out = mutableListOf<List<Int>>()
        for (i in pages.indices) {
            if (i in used) continue
            val g = mutableListOf(i)
            val textual = norm[i].length >= MIN_TEXT
            for (j in i + 1 until pages.size) {
                if (j in used) continue
                val other = norm[j].length >= MIN_TEXT
                val same = if (textual) other && norm[j] == norm[i]
                else !other && java.lang.Long.bitCount(pages[i].second xor pages[j].second) <= MAX_DISTANCE
                if (same) { g += j; used += j }
            }
            if (g.size > 1) out += g
        }
        return out
    }

    data class SizePlan(val chunks: List<List<Int>>, val oversized: List<Int>)

    fun planBySize(sizes: List<Long>, limit: Long): SizePlan {
        val chunks = mutableListOf<List<Int>>(); val over = mutableListOf<Int>()
        var cur = mutableListOf<Int>(); var sum = 0L
        sizes.forEachIndexed { i, s ->
            if (s > limit) {
                if (cur.isNotEmpty()) chunks += cur
                chunks += listOf(i); over += i; cur = mutableListOf(); sum = 0
                return@forEachIndexed
            }
            if (cur.isNotEmpty() && sum + s > limit) { chunks += cur; cur = mutableListOf(); sum = 0 }
            cur += i; sum += s
        }
        if (cur.isNotEmpty()) chunks += cur
        return SizePlan(chunks, over)
    }

    @JvmName("planBySizeInt")
    fun planBySize(sizes: List<Int>, limit: Int) = planBySize(sizes.map { it.toLong() }, limit.toLong())

    fun maxLevel(marks: List<Mark>) = marks.maxOfOrNull { it.level } ?: 0

    fun chapterRanges(marks: List<Mark>, level: Int, total: Int): List<Chapter> {
        val starts = LinkedHashMap<Int, String>()
        for (m in marks) if (m.level <= level && m.page in 0 until total && m.page !in starts) starts[m.page] = m.title
        if (starts.isEmpty()) return emptyList()
        val pages = starts.keys.sorted()
        val out = mutableListOf<Chapter>()
        if (pages[0] > 0) out += Chapter(null, 0, pages[0] - 1)
        pages.forEachIndexed { i, p -> out += Chapter(starts[p], p, if (i + 1 < pages.size) pages[i + 1] - 1 else total - 1) }
        return out
    }

    private fun safe(s: String) = s.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]+"), " ").replace(Regex("\\s+"), " ").trim().take(80).trim()

    fun fileNames(titles: List<String?>, base: String): List<String> {
        val pad = maxOf(2, titles.size.toString().length)
        val seen = HashMap<String, Int>()
        return titles.mapIndexed { i, title ->
            var t = safe(title ?: "").ifEmpty { safe(base).ifEmpty { "part" } }
            val n = (seen[t.lowercase()] ?: 0) + 1
            seen[t.lowercase()] = n
            if (n > 1) t += " ($n)"
            "${i.toString().padStart(pad, '0')} - $t.pdf"
        }
    }
}
