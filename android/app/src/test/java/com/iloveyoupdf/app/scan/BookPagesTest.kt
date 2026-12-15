package com.iloveyoupdf.app.scan

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

/** Livro with synthetic photos: spine detection, split, perspective per side and reading order. */
class BookPagesTest {
    private fun rgb(r: Int, g: Int, b: Int) = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    private fun lum(c: Int) = (((c shr 16) and 0xFF) * 299 + ((c shr 8) and 0xFF) * 587 + (c and 0xFF) * 114) / 1000
    private val paper = rgb(240, 238, 230)
    private val desk = rgb(40, 35, 30)
    private val ink = rgb(20, 20, 25)

    /**
     * An open book on a desk, shot at an angle: both pages are trapezoids (narrower at the top),
     * a shadowed spine at x = [spine], and a black mark on each page (left: 'L' block, right: 'R').
     */
    private fun spread(w: Int = 400, h: Int = 240, spine: Int = 210): IntArray {
        val px = IntArray(w * h) { desk }
        for (y in 20 until h - 20) {
            val inset = ((h - 20 - y) * 30) / h // 30 px narrower at the top
            for (x in (10 + inset) until (w - 10 - inset)) px[y * w + x] = paper
        }
        for (x in spine - 14..spine + 14) {
            val d = 150 - abs(x - spine) * 10
            for (y in 20 until h - 20) px[y * w + x] = rgb(240 - d, 238 - d, 230 - d)
        }
        for (y in 100 until 120) {
            for (x in 80 until 100) px[y * w + x] = ink
            for (x in 300 until 320) px[y * w + x] = ink
        }
        return px
    }

    @Test fun splitsTheSpreadAtTheSpine() {
        val w = 400; val h = 240
        val px = spread(w, h, spine = 210)
        val g = ScanModesLogic.findGutter(px, w, h)!!
        assertTrue("gutter at $g", g in 205..215)
        val halves = ScanModesLogic.splitBook(px, w, h)
        assertEquals(listOf(0 until g, g until w), halves)
        // each half keeps its own mark
        val left = ScanModesLogic.cropColumns(px, w, h, halves[0])
        val right = ScanModesLogic.cropColumns(px, w, h, halves[1])
        val lw = halves[0].count(); val rw = halves[1].count()
        assertEquals(ink, left[110 * lw + 90])
        assertEquals(ink, right[110 * rw + (310 - g)])
    }

    @Test fun flattenSidesMakesATrapezoidRectangular() {
        val w = 200; val h = 200
        val px = IntArray(w * h) { desk }
        for (y in 0 until h) {
            val inset = (h - y) * 40 / h // 40 px in at the top, 0 at the bottom
            for (x in inset until w - inset) px[y * w + x] = paper
        }
        val out = BookPages.flattenSides(px, w, h)
        // every row now starts and ends on paper: the slanted sides are vertical
        for (y in 0 until h) {
            assertTrue("row $y left", lum(out[y * w]) > 150)
            assertTrue("row $y right", lum(out[y * w + w - 1]) > 150)
        }
    }

    @Test fun flattenSidesLeavesAFullPageAlone() {
        val w = 50; val h = 40
        val px = IntArray(w * h) { paper }
        for (x in 10 until 20) px[20 * w + x] = ink
        assertArrayEquals(px, BookPages.flattenSides(px, w, h))
    }

    @Test fun flattenSidesIgnoresRowsWithoutAPage() {
        val w = 60; val h = 30
        val px = IntArray(w * h) { desk }
        px[5 * w + 30] = paper // one bright speck is not a page
        assertArrayEquals(px, BookPages.flattenSides(px, w, h))
    }

    @Test fun rectifyKeepsTheSize() {
        val w = 400; val h = 240
        val px = spread(w, h)
        assertEquals(w * h, BookPages.rectify(px, w, h).size)
    }

    @Test fun readingOrderLeftToRightOrRightToLeft() {
        assertEquals(listOf("esq", "dir"), BookPages.ordered(listOf("esq", "dir"), rightToLeft = false))
        assertEquals(listOf("dir", "esq"), BookPages.ordered(listOf("esq", "dir"), rightToLeft = true))
    }

    @Test fun arrangeOrdersEveryPhotoOfTheBatch() {
        // two photos → four pages; RTL flips each spread, keeps the photo order
        val order = mutableListOf<String>()
        val pages = BookPages.ordered(listOf("1L", "1R"), true) + BookPages.ordered(listOf("2L", "2R"), true)
        order += pages
        assertEquals(listOf("1R", "1L", "2R", "2L"), order)
    }
}
