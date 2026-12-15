package com.iloveyoupdf.app.scan

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Livro, per page (after [ScanModesLogic.splitBook]): perspective of each side and reading order.
 *
 * - [flattenSides]: the left and right edges of the page are found on every row and each row is
 *   stretched so both edges become vertical: with [ScanModesLogic.flattenCurl] (top/bottom per
 *   column) a page photographed at an angle (a trapezoid) comes out rectangular.
 * - [ordered]: left → right (default) or right → left (Arabic, Hebrew, manga).
 *
 * Pure ARGB IntArray code, so the tests run on the plain JVM with synthetic images.
 */
object BookPages {

    private fun lum(c: Int) = (((c shr 16) and 0xFF) * 299 + ((c shr 8) and 0xFF) * 587 + (c and 0xFF) * 114) / 1000

    /** First / last x of the bright page on row [y]; -1 when the row has no page. */
    internal fun rowEdges(px: IntArray, w: Int, y: Int, threshold: Int): Pair<Int, Int> {
        var l = -1; var r = -1
        for (x in 0 until w) if (lum(px[y * w + x]) >= threshold) { l = x; break }
        for (x in w - 1 downTo 0) if (lum(px[y * w + x]) >= threshold) { r = x; break }
        return l to r
    }

    /**
     * Straightens the page's side edges row by row. Rows where the page covers less than
     * [minCoverage] of the width (a stray bright spot, the desk) are left alone, so a page that
     * already fills the image is unchanged. Returns a new array.
     */
    fun flattenSides(px: IntArray, w: Int, h: Int, threshold: Int = 150, minCoverage: Float = 0.4f): IntArray {
        if (w < 2 || h < 1) return px.copyOf()
        val lefts = IntArray(h); val rights = IntArray(h)
        for (y in 0 until h) {
            val (l, r) = rowEdges(px, w, y, threshold)
            if (l < 0 || r - l + 1 < w * minCoverage) { lefts[y] = -1; rights[y] = -1 } else { lefts[y] = l; rights[y] = r }
        }
        // smooth the edges so text lines touching the margin don't make rows wobble
        val rad = max(2, h / 40)
        fun smooth(a: IntArray) = IntArray(h) { y ->
            var s = 0; var n = 0
            for (k in max(0, y - rad)..min(h - 1, y + rad)) if (a[k] >= 0) { s += a[k]; n++ }
            if (n == 0) -1 else (s.toFloat() / n).roundToInt()
        }
        val sl = smooth(lefts); val sr = smooth(rights)
        val out = px.copyOf()
        for (y in 0 until h) {
            if (lefts[y] < 0) continue
            // never reach past this row's own edges (onto the desk)
            val l = max(sl[y], lefts[y]); val r = min(sr[y], rights[y])
            if (l < 0 || r <= l) continue
            val span = (r - l).toFloat()
            for (x in 0 until w) {
                val sx = (l + x * span / (w - 1)).roundToInt().coerceIn(0, w - 1)
                out[y * w + x] = px[y * w + sx]
            }
        }
        return out
    }

    /** One side of the spread made rectangular: sides first, then top/bottom curvature. */
    fun rectify(px: IntArray, w: Int, h: Int): IntArray = ScanModesLogic.flattenCurl(flattenSides(px, w, h), w, h)

    /** The pages of one spread in reading order. */
    fun <T> ordered(leftThenRight: List<T>, rightToLeft: Boolean): List<T> =
        if (rightToLeft) leftThenRight.asReversed().toList() else leftThenRight
}
