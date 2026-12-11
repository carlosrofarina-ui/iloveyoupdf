package com.iloveyoupdf.app.sign

import org.junit.Assert.assertEquals
import org.junit.Test

class SignGeometryTest {
    private fun eq(expected: PdfRect, actual: PdfRect, tol: Float = 0.01f) {
        assertEquals("x", expected.x, actual.x, tol)
        assertEquals("y", expected.y, actual.y, tol)
        assertEquals("w", expected.width, actual.width, tol)
        assertEquals("h", expected.height, actual.height, tol)
    }

    private val a4 = PdfPageBox(0f, 0f, 595f, 842f, rotation = 0)

    @Test fun viewPixelsToNormalized() {
        // a 1080 x 1528.4 px rendering of A4; signature at (540, 764) sized 216 x 108 px
        val n = SignGeometry.viewToNorm(540f, 764.2f, 216f, 108f, 1080f, 1528.4f)
        assertEquals(0.5f, n.x, 0.001f)
        assertEquals(0.5f, n.y, 0.001f)
        assertEquals(0.2f, n.w, 0.001f)
        assertEquals(108f / 1528.4f, n.h, 0.001f)
    }

    @Test fun normalizedTopLeftToPdfBottomLeftOnA4() {
        // top-left quarter of the page
        eq(PdfRect(0f, 421f, 297.5f, 421f), SignGeometry.toPdf(NormRect(0f, 0f, 0.5f, 0.5f), a4))
        // a box near the bottom-right corner
        eq(PdfRect(476f, 42.1f, 59.5f, 42.1f), SignGeometry.toPdf(NormRect(0.8f, 0.9f, 0.1f, 0.05f), a4))
    }

    @Test fun letterAndCropBoxOffset() {
        val letter = PdfPageBox(0f, 0f, 612f, 792f, 0)
        eq(PdfRect(61.2f, 633.6f, 122.4f, 79.2f), SignGeometry.toPdf(NormRect(0.1f, 0.1f, 0.2f, 0.1f), letter))
        // A crop box that starts at (30, 40) shifts everything
        val cropped = PdfPageBox(30f, 40f, 500f, 700f, 0)
        eq(PdfRect(30f, 40f + 700f - 70f, 50f, 70f), SignGeometry.toPdf(NormRect(0f, 0f, 0.1f, 0.1f), cropped))
    }

    @Test fun rotatedPagesMapBackToUnrotatedSpace() {
        // A portrait 595 x 842 page with /Rotate 90 is shown landscape (842 wide x 595 tall).
        val r90 = PdfPageBox(0f, 0f, 595f, 842f, 90)
        // Top-left of the shown page is the PDF origin (0,0) for /Rotate 90.
        val box = SignGeometry.toPdf(NormRect(0f, 0f, 0.1f, 0.2f), r90)
        // shown: 84.2 wide, 119 tall; in PDF space width and height swap
        eq(PdfRect(0f, 0f, 119f, 84.2f), box)
        val r180 = PdfPageBox(0f, 0f, 595f, 842f, 180)
        // shown bottom-left corner is the PDF top-right corner
        eq(PdfRect(595f - 59.5f, 842f - 84.2f, 59.5f, 84.2f), SignGeometry.toPdf(NormRect(0f, 0.9f, 0.1f, 0.1f), r180))
        val r270 = PdfPageBox(0f, 0f, 595f, 842f, 270)
        eq(PdfRect(595f - 119f, 842f - 84.2f, 119f, 84.2f), SignGeometry.toPdf(NormRect(0f, 0f, 0.1f, 0.2f), r270))
    }

    @Test fun shownSizeSwapsForQuarterTurns() {
        assertEquals(842f to 595f, PdfPageBox(0f, 0f, 595f, 842f, 90).shownSize)
        assertEquals(595f to 842f, a4.shownSize)
    }

    @Test fun moveIsClampedInsideThePage() {
        val r = NormRect(0.8f, 0.8f, 0.3f, 0.1f)
        val moved = SignGeometry.move(r, 0.5f, -0.95f)
        assertEquals(0.7f, moved.x, 0.0001f) // 1 - w
        assertEquals(0f, moved.y, 0.0001f)
    }

    @Test fun resizeFromBottomRightKeepsAspectAndTopLeft() {
        val r = NormRect(0.2f, 0.2f, 0.2f, 0.1f)
        val bigger = SignGeometry.resize(r, Handle.BOTTOM_RIGHT, 0.2f, 0f, pageAspect = 1f)
        assertEquals(0.2f, bigger.x, 0.0001f)
        assertEquals(0.2f, bigger.y, 0.0001f)
        assertEquals(0.4f, bigger.w, 0.0001f)
        assertEquals(0.2f, bigger.h, 0.0001f)
    }

    @Test fun resizeFromTopLeftAnchorsBottomRightAndHasAMinimum() {
        val r = NormRect(0.2f, 0.2f, 0.2f, 0.1f)
        val tiny = SignGeometry.resize(r, Handle.TOP_LEFT, 0.5f, 0.5f, pageAspect = 1f)
        assertEquals(SignGeometry.MIN_W, tiny.w, 0.0001f)
        assertEquals(0.4f, tiny.x + tiny.w, 0.0001f)
        assertEquals(0.3f, tiny.y + tiny.h, 0.0001f)
    }

    @Test fun resizeNeverLeavesThePage() {
        val r = NormRect(0.7f, 0.7f, 0.2f, 0.1f)
        val big = SignGeometry.resize(r, Handle.BOTTOM_RIGHT, 0.9f, 0f, pageAspect = 1f)
        assertEquals(1f, big.x + big.w, 0.0001f)
        assert(big.y + big.h <= 1.0001f)
    }

    @Test fun aspectOfAPageIsRespectedWhenResizing() {
        // A4 page: 1 unit of width is 842/595 units of height in pixels, so keeping a 2:1 signature
        // in points needs h_norm = w_norm * (595/842) / 2.
        val r = NormRect(0.1f, 0.1f, 0.2f, 0.2f * (595f / 842f) / 2f)
        val out = SignGeometry.resize(r, Handle.BOTTOM_RIGHT, 0.1f, 0f, pageAspect = 595f / 842f)
        assertEquals(0.3f * (595f / 842f) / 2f, out.h, 0.0001f)
    }

    @Test fun signedFileName() {
        assertEquals("contrato_assinado.pdf", SignGeometry.signedName("contrato.pdf"))
        assertEquals("foto_assinado.pdf", SignGeometry.signedName("foto.JPG"))
        assertEquals("documento_assinado.pdf", SignGeometry.signedName(null))
    }

    @Test fun imageMatrixDrawsUprightOnRotatedPages() {
        val r = PdfRect(10f, 20f, 100f, 50f)
        assertEquals(listOf(100f, 0f, 0f, 50f, 10f, 20f), SignGeometry.imageMatrix(r, 0).toList())
        // /Rotate 90: the image's width runs up the PDF y axis, its height along -x
        assertEquals(listOf(0f, 50f, -100f, 0f, 110f, 20f), SignGeometry.imageMatrix(r, 90).toList())
        assertEquals(listOf(-100f, 0f, 0f, -50f, 110f, 70f), SignGeometry.imageMatrix(r, 180).toList())
        assertEquals(listOf(0f, -50f, 100f, 0f, 10f, 70f), SignGeometry.imageMatrix(r, 270).toList())
    }
}
