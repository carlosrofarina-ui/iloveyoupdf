package com.iloveyoupdf.app.scan

import com.kyant.pdfcore.searchable.InvisibleWord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class ScanModesLogicTest {
    private fun rgb(r: Int, g: Int, b: Int) = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    private fun lum(c: Int) = (((c shr 16) and 0xFF) * 299 + ((c shr 8) and 0xFF) * 587 + (c and 0xFF) * 114) / 1000
    private val paper = rgb(240, 238, 230)
    private val ink = rgb(30, 30, 35)

    private class Img(val w: Int, val h: Int, fill: Int) {
        val px = IntArray(w * h) { fill }
        operator fun get(x: Int, y: Int) = px[y * w + x]
        fun rect(x0: Int, y0: Int, x1: Int, y1: Int, c: Int) { for (y in y0 until y1) for (x in x0 until x1) px[y * w + x] = c }
    }

    @Test fun findsTheSpineOfAnOpenBook() {
        val img = Img(400, 200, paper)
        // shadow band around x = 230 (not the exact centre)
        for (x in 215 until 245) { val d = 120 - abs(x - 230) * 6; img.rect(x, 0, x + 1, 200, rgb(240 - d, 238 - d, 230 - d)) }
        val g = ScanModesLogic.findGutter(img.px, img.w, img.h)
        assertNotNull(g)
        assertTrue("gutter at $g", g!! in 225..235)
        val halves = ScanModesLogic.splitBook(img.px, img.w, img.h)
        assertEquals(2, halves.size)
        assertEquals(0, halves[0].first)
        assertEquals(399, halves[1].last)
    }

    @Test fun noSpineOnAFlatPageSplitsInTheMiddle() {
        val img = Img(400, 100, paper)
        assertNull(ScanModesLogic.findGutter(img.px, img.w, img.h))
        assertEquals(listOf(0 until 200, 200 until 400), ScanModesLogic.splitBook(img.px, img.w, img.h))
    }

    @Test fun cropColumnsCopiesTheRange() {
        val img = Img(10, 2, paper); img.rect(5, 0, 6, 2, ink)
        val out = ScanModesLogic.cropColumns(img.px, 10, 2, 5..7)
        assertEquals(6, out.size)
        assertEquals(ink, out[0]); assertEquals(ink, out[3]); assertEquals(paper, out[1])
    }

    @Test fun flattenCurlStraightensACurvedPageEdge() {
        // dark desk, a page whose top edge curves from y=10 (sides) to y=30 (middle)
        val w = 200; val h = 200
        val img = Img(w, h, rgb(40, 35, 30))
        for (x in 0 until w) {
            val top = 10 + (20 * (1 - abs(x - 100) / 100f)).toInt()
            img.rect(x, top, x + 1, 190, paper)
        }
        val out = ScanModesLogic.flattenCurl(img.px, w, h)
        // after flattening the first row is page everywhere (the curve is gone)
        val firstRowPaper = (0 until w).count { lum(out[it]) > 150 }
        assertTrue("first row paper in $firstRowPaper columns", firstRowPaper > w * 0.9)
    }

    @Test fun skinRuleAcceptsSkinRejectsPaperAndShadow() {
        assertTrue(ScanModesLogic.isSkin(rgb(224, 172, 140)))
        assertTrue(ScanModesLogic.isSkin(rgb(160, 110, 80)))
        assertFalse(ScanModesLogic.isSkin(paper))
        assertFalse(ScanModesLogic.isSkin(rgb(120, 120, 125)))
        assertFalse(ScanModesLogic.isSkin(ink))
    }

    @Test fun fingerAtTheBorderIsPaintedOverTextStays() {
        val img = Img(200, 200, paper)
        img.rect(40, 80, 160, 86, ink) // a text line
        img.rect(0, 120, 30, 150, rgb(220, 165, 130)) // a thumb entering from the left
        ScanModesLogic.removeShadowsAndFingers(img.px, img.w, img.h)
        assertFalse("finger gone", ScanModesLogic.isSkin(img[10, 135]))
        assertTrue("finger now light", lum(img[10, 135]) > 200)
        assertTrue("text kept", lum(img[100, 83]) < 90)
    }

    @Test fun skinColouredPrintInsideThePageIsKept() {
        val img = Img(200, 200, paper)
        img.rect(80, 80, 120, 120, rgb(220, 165, 130)) // a photo of a face, not touching the border
        ScanModesLogic.removeShadowsAndFingers(img.px, img.w, img.h)
        assertTrue(ScanModesLogic.isSkin(img[100, 100]))
    }

    @Test fun shadowIsFlattened() {
        val img = Img(200, 200, paper)
        img.rect(0, 0, 100, 200, rgb(150, 148, 140)) // half the page in a hand's shadow
        img.rect(20, 50, 80, 56, ink); img.rect(120, 50, 180, 56, ink)
        ScanModesLogic.removeShadowsAndFingers(img.px, img.w, img.h)
        assertTrue("shadowed paper brightened: ${lum(img[50, 150])}", lum(img[50, 150]) > 215)
        assertTrue(lum(img[50, 53]) < 120)
    }

    @Test fun receiptMakesFadedPrintDarkAndPaperWhite() {
        val img = Img(100, 100, rgb(235, 235, 228))
        img.rect(10, 40, 90, 46, rgb(150, 150, 150)) // faded thermal text
        ScanModesLogic.receipt(img.px, img.w, img.h)
        assertEquals(255, lum(img[5, 5]))
        assertTrue(lum(img[50, 43]) < 110)
    }

    @Test fun whiteboardGoesWhiteMarkerKeepsColour() {
        val img = Img(100, 100, rgb(215, 220, 222))
        img.rect(10, 40, 90, 46, rgb(40, 70, 170)) // blue marker
        ScanModesLogic.whiteboard(img.px, img.w, img.h)
        assertEquals(255, lum(img[5, 5]))
        val m = img[50, 43]
        assertTrue((m and 0xFF) > ((m shr 16) and 0xFF) + 60)
    }

    @Test fun idCardSlotsAreRealSizeAndStacked() {
        val slots = IdCardLayout.slots(595.28f, 841.89f, 856, 540)
        assertEquals(2, slots.size)
        val mm = 72f / 25.4f
        assertEquals(85.6f * mm, slots[0].width, 1f)
        assertEquals(54f * mm, slots[0].height, 1f)
        assertTrue(slots[0].bottom > slots[1].bottom + slots[1].height)
        assertEquals((595.28f - slots[0].width) / 2, slots[0].left, 0.5f)
        assertEquals(listOf(listOf(1, 2), listOf(3)), IdCardLayout.pairs(listOf(1, 2, 3)))
    }

    @Test fun ocrTextKeepsReadingOrderAndLatin1() {
        val words = listOf(
            InvisibleWord("mundo", 0.5f, 0.1f, 0.7f, 0.15f),
            InvisibleWord("Olá", 0.1f, 0.1f, 0.3f, 0.15f),
            InvisibleWord("linha", 0.1f, 0.3f, 0.3f, 0.35f),
        )
        assertEquals("Olá mundo\nlinha", OcrText.plainText(words))
        assertEquals("Olá", OcrText.latin1("Olá"))
        assertEquals("a   b", OcrText.latin1("a 中 b"))
    }
}
