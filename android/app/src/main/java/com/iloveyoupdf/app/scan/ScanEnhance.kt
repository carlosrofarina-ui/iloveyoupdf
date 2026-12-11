package com.iloveyoupdf.app.scan

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Pixel algorithms of the scanner modes and cleanups, on ARGB IntArrays (no Android, no OpenCV):
 *
 * - [findScreen]: the bright projected slide / screen in a photo (Otsu threshold + largest bright
 *   region + its four extreme corners) for the Slides mode.
 * - [stretchContrast]: levels for washed-out projections.
 * - [removeHandwriting]: Exam mode; removes blue and blue-black pen by colour, keeps printed black.
 *   Limitation: a pure black pen is the same colour as the print and is kept; pencil is kept too.
 * - [removeCreases]: flattens fold lines and uneven light by dividing by the estimated paper
 *   illumination (max filter, which erases text, then a blur).
 * - [removeBleedThrough]: the same flattening, then light grey ghosts from the back go white.
 * - [removeMoire]: screen-photo moiré is mostly colour; blurs chroma (YCbCr), barely touches luma.
 */
object ScanEnhance {

    private fun r(c: Int) = (c shr 16) and 0xFF
    private fun g(c: Int) = (c shr 8) and 0xFF
    private fun b(c: Int) = c and 0xFF
    private fun argb(a: Int, r: Int, g: Int, b: Int) =
        (a shl 24) or (r.coerceIn(0, 255) shl 16) or (g.coerceIn(0, 255) shl 8) or b.coerceIn(0, 255)
    private fun lum(c: Int) = (r(c) * 299 + g(c) * 587 + b(c) * 114) / 1000

    // ── Slides ──

    /** The screen's corners (normalized), or null when no bright region stands out. */
    fun findScreen(px: IntArray, w: Int, h: Int): Quad? {
        // work on at most 400 px on the long side
        val step = max(1, (max(w, h) + 399) / 400)
        val sw = w / step; val sh = h / step
        val l = IntArray(sw * sh) { i -> lum(px[(i / sw) * step * w + (i % sw) * step]) }
        val hist = IntArray(256).also { hs -> l.forEach { hs[it]++ } }
        val t = otsu(hist, l.size) ?: return null
        // the two classes must really differ
        val (dark, bright) = l.partition { it <= t }
        if (dark.isEmpty() || bright.isEmpty() || bright.average() - dark.average() < 60) return null
        // largest 4-connected bright component
        val label = IntArray(l.size)
        var best = 0; var bestSize = 0; var next = 1
        val queue = IntArray(l.size)
        for (s in l.indices) {
            if (l[s] <= t || label[s] != 0) continue
            var head = 0; var tail = 0
            queue[tail++] = s; label[s] = next
            while (head < tail) {
                val p = queue[head++]; val x = p % sw; val y = p / sw
                fun visit(q: Int) { if (l[q] > t && label[q] == 0) { label[q] = next; queue[tail++] = q } }
                if (x > 0) visit(p - 1); if (x < sw - 1) visit(p + 1)
                if (y > 0) visit(p - sw); if (y < sh - 1) visit(p + sw)
            }
            if (tail > bestSize) { bestSize = tail; best = next }
            next++
        }
        val share = bestSize.toFloat() / l.size
        if (share < 0.08f || share > 0.97f) return null
        var tl = 0; var tr = 0; var br = 0; var bl = 0
        var sMin = Int.MAX_VALUE; var sMax = Int.MIN_VALUE; var dMin = Int.MAX_VALUE; var dMax = Int.MIN_VALUE
        for (p in l.indices) if (label[p] == best) {
            val x = p % sw; val y = p / sw
            if (x + y < sMin) { sMin = x + y; tl = p }
            if (x + y > sMax) { sMax = x + y; br = p }
            if (x - y > dMax) { dMax = x - y; tr = p }
            if (x - y < dMin) { dMin = x - y; bl = p }
        }
        fun pt(p: Int) = Pt(((p % sw) + 0.5f) / sw, ((p / sw) + 0.5f) / sh)
        return Quad(pt(tl), pt(tr), pt(br), pt(bl))
    }

    private fun otsu(hist: IntArray, total: Int): Int? {
        var sum = 0.0
        for (i in 0..255) sum += i * hist[i].toDouble()
        var sumB = 0.0; var wB = 0; var bestVar = 0.0; var best = -1
        for (t in 0..255) {
            wB += hist[t]; if (wB == 0) continue
            val wF = total - wB; if (wF == 0) break
            sumB += t * hist[t].toDouble()
            val mB = sumB / wB; val mF = (sum - sumB) / wF
            val v = wB.toDouble() * wF * (mB - mF) * (mB - mF)
            if (v > bestVar) { bestVar = v; best = t }
        }
        return best.takeIf { it >= 0 }
    }

    /** Maps the 1st…99th luminance percentiles to black…white. */
    fun stretchContrast(px: IntArray): IntArray {
        val hist = IntArray(256).also { hs -> px.forEach { hs[lum(it)]++ } }
        fun pct(p: Float): Int { var acc = 0; val target = (px.size * p).toInt(); for (i in 0..255) { acc += hist[i]; if (acc > target) return i }; return 255 }
        val lo = pct(0.01f); val hi = pct(0.99f)
        if (hi - lo < 8) return px
        val k = 255f / (hi - lo)
        for (i in px.indices) {
            val c = px[i]
            px[i] = argb(c ushr 24, ((r(c) - lo) * k).roundToInt(), ((g(c) - lo) * k).roundToInt(), ((b(c) - lo) * k).roundToInt())
        }
        return px
    }

    // ── Exam ──

    /** Blue / blue-black ink: blue clearly above red and green, and darker than paper. */
    internal fun isPenInk(c: Int): Boolean {
        val r = r(c); val g = g(c); val b = b(c)
        return b - r >= 25 && b - g >= 10 && lum(c) < 200
    }

    fun removeHandwriting(px: IntArray, w: Int, h: Int): IntArray {
        val ink = BooleanArray(px.size) { isPenInk(px[it]) }
        // grow the mask by a pixel to catch anti-aliased stroke edges
        val mask = ink.copyOf()
        for (y in 0 until h) for (x in 0 until w) if (ink[y * w + x]) {
            for (dy in -1..1) for (dx in -1..1) {
                val xx = x + dx; val yy = y + dy
                if (xx in 0 until w && yy in 0 until h && lum(px[yy * w + xx]) < 235) mask[yy * w + xx] = true
            }
        }
        val paper = paperColor(px)
        for (i in px.indices) if (mask[i]) px[i] = paper
        return px
    }

    /** The paper: mean colour of the brightest 30% of pixels. */
    private fun paperColor(px: IntArray): Int {
        val hist = IntArray(256).also { hs -> px.forEach { hs[lum(it)]++ } }
        var acc = 0; var cut = 255
        for (i in 255 downTo 0) { acc += hist[i]; if (acc >= px.size * 0.3) { cut = i; break } }
        var rs = 0L; var gs = 0L; var bs = 0L; var n = 0
        for (c in px) if (lum(c) >= cut) { rs += r(c); gs += g(c); bs += b(c); n++ }
        return if (n == 0) argb(255, 255, 255, 255) else argb(255, (rs / n).toInt(), (gs / n).toInt(), (bs / n).toInt())
    }

    // ── Cleanups ──

    /** Paper illumination per pixel: a max filter wipes out text, a blur smooths it. */
    internal fun illumination(px: IntArray, w: Int, h: Int): FloatArray {
        val l = FloatArray(px.size) { lum(px[it]).toFloat() }
        val rMax = max(3, min(w, h) / 60)
        val mx = maxFilter(l, w, h, rMax)
        return boxBlur(mx, w, h, rMax * 2)
    }

    fun removeCreases(px: IntArray, w: Int, h: Int): IntArray {
        val bg = illumination(px, w, h)
        for (i in px.indices) {
            val k = 245f / max(bg[i], 16f)
            val c = px[i]
            px[i] = argb(c ushr 24, (r(c) * k).roundToInt(), (g(c) * k).roundToInt(), (b(c) * k).roundToInt())
        }
        return px
    }

    fun removeBleedThrough(px: IntArray, w: Int, h: Int, lo: Int = 120, hi: Int = 185): IntArray {
        removeCreases(px, w, h)
        for (i in px.indices) {
            val c = px[i]; val l = lum(c)
            px[i] = when {
                l >= hi -> argb(c ushr 24, 255, 255, 255)
                l > lo -> {
                    val t = (l - lo).toFloat() / (hi - lo); val k = t * t
                    argb(c ushr 24, (r(c) + (255 - r(c)) * k).roundToInt(), (g(c) + (255 - g(c)) * k).roundToInt(), (b(c) + (255 - b(c)) * k).roundToInt())
                }
                else -> c
            }
        }
        return px
    }

    fun removeMoire(px: IntArray, w: Int, h: Int): IntArray {
        val n = px.size
        val y = FloatArray(n); val cb = FloatArray(n); val cr = FloatArray(n)
        for (i in 0 until n) {
            val c = px[i]; val r = r(c).toFloat(); val g = g(c).toFloat(); val b = b(c).toFloat()
            y[i] = 0.299f * r + 0.587f * g + 0.114f * b
            cb[i] = -0.168736f * r - 0.331264f * g + 0.5f * b
            cr[i] = 0.5f * r - 0.418688f * g - 0.081312f * b
        }
        val rc = max(2, min(w, h) / 150)
        val cb2 = boxBlur(boxBlur(cb, w, h, rc), w, h, rc)
        val cr2 = boxBlur(boxBlur(cr, w, h, rc), w, h, rc)
        val y2 = boxBlur(y, w, h, 1)
        for (i in 0 until n) {
            val yy = y2[i]; val u = cb2[i]; val v = cr2[i]
            px[i] = argb(px[i] ushr 24, (yy + 1.402f * v).roundToInt(), (yy - 0.344136f * u - 0.714136f * v).roundToInt(), (yy + 1.772f * u).roundToInt())
        }
        return px
    }

    // ── helpers: separable filters with clamped edges ──

    internal fun boxBlur(src: FloatArray, w: Int, h: Int, r: Int): FloatArray {
        val tmp = FloatArray(src.size); val out = FloatArray(src.size)
        val win = 2 * r + 1
        for (y in 0 until h) {
            val o = y * w
            var s = 0f
            for (k in -r..r) s += src[o + k.coerceIn(0, w - 1)]
            for (x in 0 until w) {
                tmp[o + x] = s / win
                s += src[o + (x + r + 1).coerceAtMost(w - 1)] - src[o + (x - r).coerceAtLeast(0)]
            }
        }
        for (x in 0 until w) {
            var s = 0f
            for (k in -r..r) s += tmp[k.coerceIn(0, h - 1) * w + x]
            for (y in 0 until h) {
                out[y * w + x] = s / win
                s += tmp[(y + r + 1).coerceAtMost(h - 1) * w + x] - tmp[(y - r).coerceAtLeast(0) * w + x]
            }
        }
        return out
    }

    internal fun maxFilter(src: FloatArray, w: Int, h: Int, r: Int): FloatArray {
        val tmp = FloatArray(src.size); val out = FloatArray(src.size)
        for (y in 0 until h) for (x in 0 until w) {
            var m = 0f
            for (k in max(0, x - r)..min(w - 1, x + r)) m = max(m, src[y * w + k])
            tmp[y * w + x] = m
        }
        for (x in 0 until w) for (y in 0 until h) {
            var m = 0f
            for (k in max(0, y - r)..min(h - 1, y + r)) m = max(m, tmp[k * w + x])
            out[y * w + x] = m
        }
        return out
    }
}
