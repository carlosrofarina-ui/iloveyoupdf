package com.iloveyoupdf.app.scan

import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.max
import kotlin.math.sqrt

/**
 * Finds the page in a photo: the largest region that differs from the photo's border (the desk),
 * then its convex hull, cut down to four corners and refined by fitting a line to each side.
 * Works for a light sheet on a dark desk and a dark sheet on a light table, tilted or in strong
 * perspective. Plain ARGB arrays, so it is tested on synthetic images without Android.
 */
object DocumentDetect {
    private const val WORK_SIDE = 320

    private fun lum(c: Int) = (((c shr 16) and 0xFF) * 299 + ((c shr 8) and 0xFF) * 587 + (c and 0xFF) * 114) / 1000

    /** The page's corners (normalized, clockwise from top-left), or null when none stands out. */
    fun find(px: IntArray, w: Int, h: Int): Quad? {
        if (w < 8 || h < 8) return null
        val step = max(1, (max(w, h) + WORK_SIDE - 1) / WORK_SIDE)
        val sw = w / step; val sh = h / step
        // box-average down to the working size (removes sensor noise and paper texture)
        val l = IntArray(sw * sh)
        for (y in 0 until sh) for (x in 0 until sw) {
            var s = 0
            for (dy in 0 until step) for (dx in 0 until step) s += lum(px[(y * step + dy) * w + x * step + dx])
            l[y * sw + x] = s / (step * step)
        }
        // the desk: the photo's border, median and spread
        val border = ArrayList<Int>(2 * (sw + sh))
        for (x in 0 until sw) { border += l[x]; border += l[(sh - 1) * sw + x] }
        for (y in 1 until sh - 1) { border += l[y * sw]; border += l[y * sw + sw - 1] }
        border.sort()
        val desk = border[border.size / 2]
        val mad = border.map { abs(it - desk) }.sorted()[border.size / 2]
        val t = (mad * 4).coerceIn(30, 80)
        val fg = BooleanArray(l.size) { abs(l[it] - desk) > t }

        // largest 4-connected foreground region
        val label = IntArray(l.size)
        val queue = IntArray(l.size)
        var best = 0; var bestSize = 0; var bestTouch = 0; var next = 1
        for (s in l.indices) {
            if (!fg[s] || label[s] != 0) continue
            var head = 0; var tail = 0
            queue[tail++] = s; label[s] = next
            var touch = 0
            while (head < tail) {
                val p = queue[head++]; val x = p % sw; val y = p / sw
                if (x == 0) touch = touch or 1; if (x == sw - 1) touch = touch or 2
                if (y == 0) touch = touch or 4; if (y == sh - 1) touch = touch or 8
                fun visit(q: Int) { if (fg[q] && label[q] == 0) { label[q] = next; queue[tail++] = q } }
                if (x > 0) visit(p - 1); if (x < sw - 1) visit(p + 1)
                if (y > 0) visit(p - sw); if (y < sh - 1) visit(p + sw)
            }
            if (tail > bestSize) { bestSize = tail; best = next; bestTouch = touch }
            next++
        }
        val share = bestSize.toFloat() / l.size
        if (share < 0.08f || share > 0.97f || Integer.bitCount(bestTouch) > 2) return null

        // outline points: each row's leftmost and rightmost pixel of the region (pixel edges)
        val pts = ArrayList<DoubleArray>()
        for (y in 0 until sh) {
            var a = -1; var b = -1
            for (x in 0 until sw) if (label[y * sw + x] == best) { if (a < 0) a = x; b = x }
            if (a >= 0) {
                pts += doubleArrayOf(a.toDouble(), y.toDouble()); pts += doubleArrayOf(a.toDouble(), y + 1.0)
                pts += doubleArrayOf(b + 1.0, y.toDouble()); pts += doubleArrayOf(b + 1.0, y + 1.0)
            }
        }
        val hull = hull(pts)
        if (hull.size < 4) return null
        val corners = simplify(hull)
        val refined = refine(hull, corners) ?: corners.map { hull[it] }
        // clockwise (y down) from the top-left corner
        val cx = refined.sumOf { it[0] } / 4; val cy = refined.sumOf { it[1] } / 4
        val sorted = refined.sortedBy { atan2(it[1] - cy, it[0] - cx) }
        val start = sorted.indices.minBy { sorted[it][0] + sorted[it][1] }
        val ordered = (0..3).map { sorted[(start + it) % 4] }
        fun pt(p: DoubleArray) = Pt((p[0] / sw).toFloat().coerceIn(0f, 1f), (p[1] / sh).toFloat().coerceIn(0f, 1f))
        val q = Quad(pt(ordered[0]), pt(ordered[1]), pt(ordered[2]), pt(ordered[3]))
        return q.takeIf { CropGeometry.isValid(it) }
    }

    private fun cross(o: DoubleArray, a: DoubleArray, b: DoubleArray) =
        (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    /** Andrew's monotone chain. */
    internal fun hull(points: List<DoubleArray>): List<DoubleArray> {
        val p = points.distinctBy { it[0] to it[1] }.sortedWith(compareBy({ it[0] }, { it[1] }))
        if (p.size < 3) return p
        val lower = ArrayList<DoubleArray>(); val upper = ArrayList<DoubleArray>()
        for (q in p) { while (lower.size >= 2 && cross(lower[lower.size - 2], lower.last(), q) <= 0) lower.removeAt(lower.size - 1); lower += q }
        for (q in p.asReversed()) { while (upper.size >= 2 && cross(upper[upper.size - 2], upper.last(), q) <= 0) upper.removeAt(upper.size - 1); upper += q }
        return lower.dropLast(1) + upper.dropLast(1)
    }

    /** Indices of four hull vertices: drop the vertex that costs the least area until four remain. */
    private fun simplify(hull: List<DoubleArray>): List<Int> {
        val idx = hull.indices.toMutableList()
        while (idx.size > 4) {
            val n = idx.size
            val k = (0 until n).minBy { i -> abs(cross(hull[idx[(i + n - 1) % n]], hull[idx[i]], hull[idx[(i + 1) % n]])) }
            idx.removeAt(k)
        }
        return idx
    }

    /** Fits a line to the hull points of each side and intersects neighbours; null if degenerate. */
    private fun refine(hull: List<DoubleArray>, corners: List<Int>): List<DoubleArray>? {
        val n = hull.size
        val lines = (0..3).map { s ->
            val a = corners[s]; val b = corners[(s + 1) % 4]
            val side = ArrayList<DoubleArray>()
            var i = a
            while (true) { side += hull[i]; if (i == b) break; i = (i + 1) % n }
            fitLine(side) ?: return null
        }
        return (0..3).map { s -> intersect(lines[(s + 3) % 4], lines[s]) ?: return null }
    }

    /** Total least squares: (px, py, dx, dy). */
    private fun fitLine(p: List<DoubleArray>): DoubleArray? {
        if (p.size < 2) return null
        val mx = p.sumOf { it[0] } / p.size; val my = p.sumOf { it[1] } / p.size
        var sxx = 0.0; var syy = 0.0; var sxy = 0.0
        for (q in p) { val dx = q[0] - mx; val dy = q[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy }
        val theta = 0.5 * atan2(2 * sxy, sxx - syy)
        val dx = kotlin.math.cos(theta); val dy = kotlin.math.sin(theta)
        if (sqrt(sxx + syy) < 1e-9) return null
        return doubleArrayOf(mx, my, dx, dy)
    }

    private fun intersect(a: DoubleArray, b: DoubleArray): DoubleArray? {
        val den = a[2] * b[3] - a[3] * b[2]
        if (abs(den) < 1e-6) return null
        val t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / den
        return doubleArrayOf(a[0] + t * a[2], a[1] + t * a[3])
    }
}
