package com.iloveyoupdf.app.scan

import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.hypot

/** Page detection on synthetic photos: a sheet on a desk, tilted, with text and noise. */
class DocumentDetectTest {
    private fun rgb(v: Int) = (0xFF shl 24) or (v shl 16) or (v shl 8) or v

    private fun inside(x: Float, y: Float, q: List<Pt>): Boolean {
        var c = false
        for (i in q.indices) {
            val a = q[i]; val b = q[(i + q.size - 1) % q.size]
            if ((a.y > y) != (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c
        }
        return c
    }

    /** [corners] in pixels; paper 235, desk [desk], dark text lines inside, deterministic noise. */
    private fun photo(w: Int, h: Int, corners: List<Pt>, desk: Int = 110, paper: Int = 235): IntArray {
        var seed = 7
        return IntArray(w * h) { i ->
            val x = i % w; val y = i / w
            seed = seed * 1103515245 + 12345
            val noise = ((seed ushr 16) % 21) - 10
            val onPaper = inside(x + 0.5f, y + 0.5f, corners)
            val text = onPaper && y % 24 in 10..13 && x % 97 > 15
            rgb(((if (text) 40 else if (onPaper) paper else desk) + noise).coerceIn(0, 255))
        }
    }

    private fun assertNear(expected: List<Pt>, got: Quad, w: Int, h: Int, tol: Float) {
        got.points.zip(expected).forEach { (g, e) ->
            val d = hypot(g.x * w - e.x, g.y * h - e.y)
            assertTrue("corner $g (px ${g.x * w},${g.y * h}) far from $e: $d", d < tol)
        }
    }

    @Test fun findsATiltedSheetOnADesk() {
        val c = listOf(Pt(80f, 60f), Pt(520f, 90f), Pt(500f, 760f), Pt(60f, 730f))
        val q = DocumentDetect.find(photo(600, 800, c), 600, 800)
        assertNotNull(q); assertNear(c, q!!, 600, 800, 14f)
    }

    @Test fun findsAnAxisAlignedSheet() {
        val c = listOf(Pt(100f, 100f), Pt(500f, 100f), Pt(500f, 700f), Pt(100f, 700f))
        val q = DocumentDetect.find(photo(600, 800, c), 600, 800)
        assertNotNull(q); assertNear(c, q!!, 600, 800, 12f)
    }

    @Test fun findsAStronglyPerspectiveSheet() {
        val c = listOf(Pt(200f, 120f), Pt(420f, 140f), Pt(560f, 740f), Pt(40f, 700f))
        val q = DocumentDetect.find(photo(600, 800, c), 600, 800)
        assertNotNull(q); assertNear(c, q!!, 600, 800, 16f)
    }

    @Test fun findsADarkSheetOnALightTable() {
        val c = listOf(Pt(90f, 80f), Pt(510f, 70f), Pt(520f, 720f), Pt(80f, 740f))
        val q = DocumentDetect.find(photo(600, 800, c, desk = 230, paper = 120), 600, 800)
        assertNotNull(q); assertNear(c, q!!, 600, 800, 14f)
    }

    @Test fun returnsNullOnAFlatImage() {
        assertNull(DocumentDetect.find(IntArray(300 * 400) { rgb(128) }, 300, 400))
    }

    @Test fun returnsNullWhenThePageFillsThePhoto() {
        val c = listOf(Pt(-5f, -5f), Pt(305f, -5f), Pt(305f, 405f), Pt(-5f, 405f))
        assertNull(DocumentDetect.find(photo(300, 400, c), 300, 400))
    }
}
