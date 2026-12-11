package com.iloveyoupdf.app.scan

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

/** The scanner's pixel algorithms, on synthetic images (plain ARGB arrays, no Android). */
class ScanEnhanceTest {
    private fun rgb(r: Int, g: Int, b: Int) = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    private fun r(c: Int) = (c shr 16) and 0xFF
    private fun g(c: Int) = (c shr 8) and 0xFF
    private fun b(c: Int) = c and 0xFF
    private fun lum(c: Int) = (r(c) * 299 + g(c) * 587 + b(c) * 114) / 1000

    private class Img(val w: Int, val h: Int, fill: Int) {
        val px = IntArray(w * h) { fill }
        operator fun get(x: Int, y: Int) = px[y * w + x]
        fun rect(x0: Int, y0: Int, x1: Int, y1: Int, c: Int) { for (y in y0 until y1) for (x in x0 until x1) px[y * w + x] = c }
    }

    private fun inside(x: Float, y: Float, q: List<Pair<Float, Float>>): Boolean {
        var c = false
        for (i in q.indices) {
            val (xi, yi) = q[i]; val (xj, yj) = q[(i + q.size - 1) % q.size]
            if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c
        }
        return c
    }

    // ── Slides ──

    @Test fun findsATiltedBrightScreenInADarkRoom() {
        val w = 400; val h = 300
        val corners = listOf(60f to 50f, 330f to 70f, 350f to 250f, 40f to 230f)
        val img = Img(w, h, rgb(35, 32, 40))
        for (y in 0 until h) for (x in 0 until w) if (inside(x + 0.5f, y + 0.5f, corners)) img.px[y * w + x] = rgb(225, 228, 235)
        val q = ScanEnhance.findScreen(img.px, w, h)!!
        val found = q.points.map { it.x * w to it.y * h }
        corners.zip(found).forEach { (e, f) ->
            assertTrue("corner $e vs $f", abs(e.first - f.first) < 8 && abs(e.second - f.second) < 8)
        }
    }

    @Test fun noScreenInAFlatImage() {
        val img = Img(200, 150, rgb(128, 128, 128))
        assertEquals(null, ScanEnhance.findScreen(img.px, 200, 150))
    }

    @Test fun slideContrastStretchesAWashedOutProjection() {
        val img = Img(100, 100, rgb(150, 150, 160))
        img.rect(20, 20, 80, 30, rgb(110, 110, 120)) // pale "text"
        val out = ScanEnhance.stretchContrast(img.px.copyOf())
        assertTrue("background brighter", lum(out[0]) > 200)
        assertTrue("text darker", lum(out[25 * 100 + 50]) < 60)
    }

    // ── Exam: remove pen, keep print ──

    @Test fun removesBluePenAndKeepsPrintedBlack() {
        val img = Img(120, 80, rgb(246, 244, 238))
        img.rect(10, 10, 110, 16, rgb(25, 25, 28))     // printed line
        img.rect(10, 40, 110, 44, rgb(30, 60, 170))    // blue ballpoint
        img.rect(10, 60, 110, 63, rgb(35, 40, 85))     // blue-black gel pen
        val out = ScanEnhance.removeHandwriting(img.px.copyOf(), 120, 80)
        assertTrue("print kept", lum(out[12 * 120 + 50]) < 50)
        assertTrue("blue pen gone", lum(out[42 * 120 + 50]) > 220)
        assertTrue("blue-black pen gone", lum(out[61 * 120 + 50]) > 220)
        assertTrue("paper untouched", lum(out[30 * 120 + 50]) > 235)
    }

    @Test fun pureBlackHandwritingIsALimitation() {
        // documented: a black pen with the same colour as the print is kept
        val img = Img(60, 40, rgb(246, 244, 238))
        img.rect(5, 20, 55, 23, rgb(22, 22, 24))
        val out = ScanEnhance.removeHandwriting(img.px.copyOf(), 60, 40)
        assertTrue(lum(out[21 * 60 + 30]) < 50)
    }

    // ── Cleanups ──

    @Test fun flattensACreaseShadowButKeepsText() {
        val w = 200; val h = 100
        val img = Img(w, h, rgb(240, 240, 236))
        for (y in 0 until h) for (x in 90 until 110) img.px[y * w + x] = rgb(170, 170, 166) // fold shadow
        img.rect(20, 48, 180, 52, rgb(20, 20, 20))                                          // text across it
        val out = ScanEnhance.removeCreases(img.px.copyOf(), w, h)
        val paperIn = lum(out[20 * w + 100]); val paperOut = lum(out[20 * w + 40])
        assertTrue("crease flattened: $paperIn vs $paperOut", abs(paperIn - paperOut) < 20)
        assertTrue("text kept", lum(out[50 * w + 100]) < 80 && lum(out[50 * w + 40]) < 80)
    }

    @Test fun bleedThroughGoesWhiteRealInkStays() {
        val img = Img(100, 60, rgb(238, 236, 230))
        img.rect(10, 10, 90, 14, rgb(200, 198, 194)) // ghost text from the back
        img.rect(10, 40, 90, 44, rgb(30, 30, 35))    // front text
        val out = ScanEnhance.removeBleedThrough(img.px.copyOf(), 100, 60)
        assertTrue("ghost removed", lum(out[12 * 100 + 50]) > 240)
        assertTrue("ink kept", lum(out[42 * 100 + 50]) < 60)
    }

    @Test fun moireChromaIsSmoothedLumaKept() {
        val w = 64; val h = 64
        val img = Img(w, h, 0)
        for (y in 0 until h) for (x in 0 until w) img.px[y * w + x] = if ((x + y) % 2 == 0) rgb(200, 120, 200) else rgb(120, 200, 120)
        val out = ScanEnhance.removeMoire(img.px.copyOf(), w, h)
        fun chromaSpread(p: IntArray) = p.map { r(it) - g(it) }.let { v -> v.max() - v.min() }
        assertTrue("chroma pattern reduced", chromaSpread(out) < chromaSpread(img.px) / 4)
        val meanIn = img.px.map(::lum).average(); val meanOut = out.map(::lum).average()
        assertEquals(meanIn, meanOut, 6.0)
    }
}
