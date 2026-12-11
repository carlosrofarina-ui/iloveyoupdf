package com.iloveyoupdf.app.scan

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Pixel algorithms of the v2 scanner modes, on ARGB IntArrays (no Android, so plain JVM tests):
 *
 * - [findGutter] / [splitBook]: Livro; the spine of an open book is the darkest vertical band near
 *   the middle, so each photo becomes two pages.
 * - [flattenCurl]: reduces page curvature: the page's top and bottom edges are found in every
 *   column and each column is stretched so both edges become straight lines.
 * - [removeShadowsAndFingers]: divides by the estimated illumination (hand/phone shadows go
 *   away) and paints skin-coloured blobs touching the border (fingers holding the page) with paper.
 * - [receipt]: thermal paper, faded: flatten the light, greyscale, strong levels.
 * - [whiteboard]: flatten the light (glare), push the board to white, saturate the marker colours.
 * - [IdCardLayout]: Identidade; front and back of a card on one page, real size (85.6 × 54 mm).
 */
object ScanModesLogic {

    private fun r(c: Int) = (c shr 16) and 0xFF
    private fun g(c: Int) = (c shr 8) and 0xFF
    private fun b(c: Int) = c and 0xFF
    private fun argb(a: Int, r: Int, g: Int, b: Int) =
        (a shl 24) or (r.coerceIn(0, 255) shl 16) or (g.coerceIn(0, 255) shl 8) or b.coerceIn(0, 255)
    private fun lum(c: Int) = (r(c) * 299 + g(c) * 587 + b(c) * 114) / 1000

    // ── Livro ──

    /** x of the book's spine: the darkest column band in the middle 30–70%; null if no clear dip. */
    fun findGutter(px: IntArray, w: Int, h: Int): Int? {
        if (w < 20 || h < 4) return null
        val col = FloatArray(w)
        for (x in 0 until w) {
            var s = 0L
            for (y in 0 until h) s += lum(px[y * w + x])
            col[x] = s.toFloat() / h
        }
        val r = max(1, w / 100)
        val smooth = FloatArray(w) { x ->
            var s = 0f; var n = 0
            for (k in max(0, x - r)..min(w - 1, x + r)) { s += col[k]; n++ }
            s / n
        }
        val lo = (w * 0.3f).toInt(); val hi = (w * 0.7f).toInt()
        var best = lo
        for (x in lo..hi) if (smooth[x] < smooth[best]) best = x
        val pageLevel = (smooth.slice(lo..hi).sorted().let { it[it.size * 3 / 4] })
        return if (pageLevel - smooth[best] >= 12f) best else null
    }

    /** The two halves (left page, right page) as (x0, x1) column ranges; the whole width when no gutter. */
    fun splitBook(px: IntArray, w: Int, h: Int): List<IntRange> {
        val g = findGutter(px, w, h) ?: (w / 2)
        return listOf(0 until g, g until w)
    }

    /** Copies columns [range] of [px] into a new array (width = range size). */
    fun cropColumns(px: IntArray, w: Int, h: Int, range: IntRange): IntArray {
        val nw = range.last - range.first + 1
        val out = IntArray(nw * h)
        for (y in 0 until h) System.arraycopy(px, y * w + range.first, out, y * nw, nw)
        return out
    }

    /** First y from the top / bottom where the (bright) page starts in column [x]; -1 if none. */
    private fun edges(px: IntArray, w: Int, h: Int, x: Int, threshold: Int): Pair<Int, Int> {
        var top = -1; var bottom = -1
        for (y in 0 until h) if (lum(px[y * w + x]) >= threshold) { top = y; break }
        for (y in h - 1 downTo 0) if (lum(px[y * w + x]) >= threshold) { bottom = y; break }
        return top to bottom
    }

    /**
     * Straightens a curled page: per column, the page's top and bottom edges (where the page,
     * brighter than [threshold], meets the darker background) are mapped to the image's top and
     * bottom rows. Columns with no page are left alone. Returns a new array.
     */
    fun flattenCurl(px: IntArray, w: Int, h: Int, threshold: Int = 150): IntArray {
        val tops = IntArray(w); val bottoms = IntArray(w)
        for (x in 0 until w) { val (t, bm) = edges(px, w, h, x, threshold); tops[x] = t; bottoms[x] = bm }
        // smooth the edge curves so text inside the page doesn't wobble them
        val r = max(2, w / 40)
        fun smooth(a: IntArray) = IntArray(w) { x ->
            var s = 0; var n = 0
            for (k in max(0, x - r)..min(w - 1, x + r)) if (a[k] >= 0) { s += a[k]; n++ }
            if (n == 0) -1 else (s.toFloat() / n).roundToInt()
        }
        val st = smooth(tops); val sb = smooth(bottoms)
        val out = px.copyOf()
        for (x in 0 until w) {
            val t = st[x]; val bm = sb[x]
            if (t < 0 || bm <= t) continue
            val span = (bm - t).toFloat()
            for (y in 0 until h) {
                val sy = (t + y * span / (h - 1).coerceAtLeast(1)).roundToInt().coerceIn(0, h - 1)
                out[y * w + x] = px[sy * w + x]
            }
        }
        return out
    }

    // ── Sombra e dedos ──

    /** Classic RGB skin rule (Kovac et al.), tuned to reject paper and grey shadows. */
    internal fun isSkin(c: Int): Boolean {
        val r = r(c); val g = g(c); val b = b(c)
        val mx = max(r, max(g, b)); val mn = min(r, min(g, b))
        return r > 95 && g > 40 && b > 20 && mx - mn > 15 && abs(r - g) > 15 && r > g && r > b
    }

    fun removeShadowsAndFingers(px: IntArray, w: Int, h: Int): IntArray {
        // fingers first, so their colour doesn't feed the illumination estimate
        val skin = BooleanArray(px.size) { isSkin(px[it]) }
        val reach = BooleanArray(px.size)
        val queue = IntArray(px.size); var tail = 0
        fun seed(i: Int) { if (skin[i] && !reach[i]) { reach[i] = true; queue[tail++] = i } }
        for (x in 0 until w) { seed(x); seed((h - 1) * w + x) }
        for (y in 0 until h) { seed(y * w); seed(y * w + w - 1) }
        var head = 0
        while (head < tail) {
            val p = queue[head++]; val x = p % w; val y = p / w
            if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1)
            if (y > 0) seed(p - w); if (y < h - 1) seed(p + w)
        }
        if (tail > 0) {
            val paper = paper(px, reach)
            // grow by 2 px to catch the soft finger edge
            val grown = reach.copyOf()
            for (y in 0 until h) for (x in 0 until w) if (reach[y * w + x]) {
                for (dy in -2..2) for (dx in -2..2) {
                    val xx = x + dx; val yy = y + dy
                    if (xx in 0 until w && yy in 0 until h) grown[yy * w + xx] = true
                }
            }
            for (i in px.indices) if (grown[i]) px[i] = paper
        }
        return ScanEnhance.removeCreases(px, w, h)
    }

    private fun paper(px: IntArray, exclude: BooleanArray): Int {
        val ls = ArrayList<Int>()
        for (i in px.indices) if (!exclude[i]) ls.add(lum(px[i]))
        if (ls.isEmpty()) return argb(255, 255, 255, 255)
        ls.sort()
        val cut = ls[(ls.size * 0.7).toInt().coerceAtMost(ls.size - 1)]
        var rs = 0L; var gs = 0L; var bs = 0L; var n = 0
        for (i in px.indices) if (!exclude[i] && lum(px[i]) >= cut) { rs += r(px[i]); gs += g(px[i]); bs += b(px[i]); n++ }
        return if (n == 0) argb(255, 255, 255, 255) else argb(255, (rs / n).toInt(), (gs / n).toInt(), (bs / n).toInt())
    }

    // ── Recibo e quadro ──

    fun receipt(px: IntArray, w: Int, h: Int): IntArray {
        ScanEnhance.removeCreases(px, w, h)
        for (i in px.indices) {
            val l = lum(px[i])
            // faded thermal print sits around 120–200: pull it towards black, paper to white
            val v = when {
                l >= 215 -> 255
                l <= 90 -> 0
                else -> ((l - 90) * 255f / 125f).let { it * it / 255f }.roundToInt()
            }
            px[i] = argb(px[i] ushr 24, v, v, v)
        }
        return px
    }

    fun whiteboard(px: IntArray, w: Int, h: Int): IntArray {
        ScanEnhance.removeCreases(px, w, h)
        for (i in px.indices) {
            val c = px[i]; val l = lum(c)
            if (l >= 200) { px[i] = argb(c ushr 24, 255, 255, 255); continue }
            // marker: saturate around its own luma
            val k = 1.6f
            px[i] = argb(c ushr 24,
                (l + (r(c) - l) * k).roundToInt() - 20,
                (l + (g(c) - l) * k).roundToInt() - 20,
                (l + (b(c) - l) * k).roundToInt() - 20)
        }
        return px
    }
}

/** Front and back of an ID card on one page, each at real size (ISO/IEC 7810 ID-1, 85.6 × 54 mm). */
object IdCardLayout {
    const val CARD_W_MM = 85.6f
    const val CARD_H_MM = 54f
    private const val PT_PER_MM = 72f / 25.4f

    /** A rectangle in page points, origin bottom-left. */
    data class Slot(val left: Float, val bottom: Float, val width: Float, val height: Float)

    /**
     * The two slots (front on top, back below) on a [pageW] × [pageH] page; the card is fitted
     * inside the real-size box keeping the photo's aspect [imgW]:[imgH].
     */
    fun slots(pageW: Float, pageH: Float, imgW: Int, imgH: Int): List<Slot> {
        val boxW = CARD_W_MM * PT_PER_MM; val boxH = CARD_H_MM * PT_PER_MM
        val s = min(boxW / imgW, boxH / imgH)
        val w = imgW * s; val h = imgH * s
        val gap = 12f * PT_PER_MM
        val left = (pageW - w) / 2
        val topFirst = pageH * 0.62f + boxH / 2
        return listOf(Slot(left, topFirst - h, w, h), Slot(left, topFirst - boxH - gap - h, w, h))
    }

    /** Pairs pages (1+2, 3+4, …); an odd last page goes alone. */
    fun <T> pairs(pages: List<T>): List<List<T>> = pages.chunked(2)
}
