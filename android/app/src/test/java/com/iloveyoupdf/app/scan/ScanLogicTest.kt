package com.iloveyoupdf.app.scan

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import com.iloveyoupdf.app.ui.scan.CropMode
import com.iloveyoupdf.app.ui.scan.moveCorner
import java.util.Calendar

class ScanLogicTest {
    private val now = Calendar.getInstance().apply { clear(); set(2026, Calendar.DECEMBER, 11, 2, 35, 7) }.time

    // ── file names ──

    @Test fun singlePdfName() =
        assertEquals("iloveyoupdf.org-2026-12-11_02-35-07.pdf", ScanNaming.pdf(now))

    @Test fun batchPdfNamesAreNumbered() {
        assertEquals("iloveyoupdf.org-2026-12-11_02-35-07-01.pdf", ScanNaming.pdf(now, 1))
        assertEquals("iloveyoupdf.org-2026-12-11_02-35-07-12.pdf", ScanNaming.pdf(now, 12))
    }

    @Test fun zipName() =
        assertEquals("iloveyoupdf.org-2026-12-11_02-35-07.zip", ScanNaming.zip(now))

    // ── page sizes ──

    @Test fun pageSizesInPoints() {
        assertEquals(PageSize(595.28f, 841.89f), PageFormat.A4.pageSize(1000, 2000))
        assertEquals(PageSize(612f, 792f), PageFormat.LETTER.pageSize(1000, 2000))
        // Landscape images get a landscape page.
        assertEquals(PageSize(841.89f, 595.28f), PageFormat.A4.pageSize(3000, 2000))
    }

    @Test fun fitPageFollowsImageAspectPlusWatermarkBand() {
        val size = PageFormat.FIT.pageSize(1000, 1500)
        val layout = WatermarkLayout.compute(size)
        val content = layout.content
        // The image fills the content box exactly at its own aspect ratio.
        assertEquals(1000f / 1500f, content.width / content.height, 0.01f)
    }

    // ── watermark ──

    private fun checkWatermark(size: PageSize) {
        val l = WatermarkLayout.compute(size)
        // ~3% of the page height
        assertEquals(size.height * 0.03f, l.height, 0.01f)
        // bottom-right, inside the safety margin
        assertTrue(l.text.right <= size.width - l.margin + 0.01f)
        assertTrue(l.symbol.bottom >= l.margin - 0.01f)
        assertTrue("symbol left of text", l.symbol.right <= l.text.left)
        assertEquals(l.symbol.bottom, l.text.bottom, 0.01f)
        assertEquals(l.height, l.symbol.height, 0.01f)
        // in the right half and the bottom band
        assertTrue(l.symbol.left > size.width / 2)
        assertTrue(l.symbol.top < size.height * 0.1f)
        // never overlaps the content box (PDF coordinates: y up)
        assertTrue("content above watermark", l.content.bottom >= l.symbol.top + l.margin / 2 - 0.01f)
        assertEquals(0.6f, l.opacity, 0.001f)
    }

    @Test fun watermarkOnA4() = checkWatermark(PageFormat.A4.pageSize(1000, 1414))
    @Test fun watermarkOnLetter() = checkWatermark(PageFormat.LETTER.pageSize(1000, 1294))
    @Test fun watermarkOnLandscapeA4() = checkWatermark(PageFormat.A4.pageSize(1414, 1000))

    @Test fun imageIsFittedCenteredInContent() {
        val box = Box(10f, 100f, 210f, 500f) // 200 x 400
        val r = WatermarkLayout.fit(400, 400, box)
        assertEquals(200f, r.width, 0.01f)
        assertEquals(200f, r.height, 0.01f)
        assertEquals(200f, r.bottom, 0.01f) // centered vertically: 100 + (400-200)/2
    }

    // ── editing ──

    @Test fun rotateCyclesQuarterTurns() {
        var e = PageEdit()
        repeat(3) { e = e.rotated() }
        assertEquals(270, e.rotation)
        assertEquals(0, e.rotated().rotation)
    }

    @Test fun quadOutputSizeUsesLongestOppositeEdges() {
        val q = Quad(Pt(0f, 0f), Pt(100f, 10f), Pt(110f, 210f), Pt(5f, 200f))
        val (w, h) = q.outputSize()
        assertEquals(105, w) // longest of top (~100.5) and bottom (~105.5) edges
        assertEquals(200, h) // longest of left (~200.1) and right (~200.2) edges
    }

    @Test fun fullQuadIsUnitSquare() {
        assertTrue(Quad.FULL.isFull)
        assertTrue(!Quad.FULL.copy(tl = Pt(0.1f, 0f)).isFull)
    }

    @Test fun scaleForMaxSide() {
        assertEquals(1f, ImageQuality.HIGH.scaleFor(1000, 800), 0.001f)
        assertEquals(0.5f, ImageQuality.MEDIUM.scaleFor(3200, 1000), 0.001f)
    }

    @Test fun rectangleCropKeepsARectangleWhileCornersMoveFreely() {
        val r = Quad.FULL.moveCorner(2, Pt(0.6f, 0.7f), CropMode.RECT)
        assertEquals(Quad.rect(0f, 0f, 0.6f, 0.7f), r)
        val q = Quad.FULL.moveCorner(1, Pt(0.8f, 0.2f), CropMode.CORNERS)
        assertEquals(Pt(0.8f, 0.2f), q.tr)
        assertEquals(Pt(1f, 1f), q.br)
        // clamped to the image
        assertEquals(Pt(0f, 0f), Quad.FULL.moveCorner(0, Pt(-1f, -2f), CropMode.CORNERS).tl)
    }
}
