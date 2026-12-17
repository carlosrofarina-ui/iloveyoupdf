package com.iloveyoupdf.app.scan

import com.iloveyoupdf.app.scan.CropGeometry.Grab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Pure crop geometry: hit testing, dragging, limits, validity. */
class CropGeometryTest {
    private fun assertQuad(e: Quad, a: Quad) = e.points.zip(a.points).forEach { (x, y) ->
        assertEquals(x.x, y.x, 1e-4f); assertEquals(x.y, y.y, 1e-4f)
    }

    private val q = Quad(Pt(0.1f, 0.1f), Pt(0.9f, 0.1f), Pt(0.9f, 0.9f), Pt(0.1f, 0.9f))

    @Test fun grabsTheNearestCornerWithinRadius() {
        // image 1000x1000, radius 50px
        assertEquals(Grab.Corner(0), CropGeometry.grab(q, Pt(130f, 120f), 1000f, 1000f, 50f))
        assertEquals(Grab.Corner(2), CropGeometry.grab(q, Pt(880f, 930f), 1000f, 1000f, 50f))
    }

    @Test fun cornersBeatEdgesAndEdgesBeatTheBody() {
        assertEquals(Grab.Edge(0), CropGeometry.grab(q, Pt(500f, 110f), 1000f, 1000f, 50f))
        assertEquals(Grab.Edge(1), CropGeometry.grab(q, Pt(905f, 500f), 1000f, 1000f, 50f))
        assertEquals(Grab.Body, CropGeometry.grab(q, Pt(500f, 500f), 1000f, 1000f, 50f))
        assertEquals(Grab.None, CropGeometry.grab(q, Pt(20f, 500f), 1000f, 1000f, 50f))
    }

    @Test fun cornerTouchOutsideTheImageStillGrabs() {
        assertEquals(Grab.Corner(0), CropGeometry.grab(Quad.FULL, Pt(-20f, -20f), 1000f, 1000f, 50f))
    }

    @Test fun cornerDragIsClampedToTheImage() {
        val r = CropGeometry.dragCorner(q, 0, Pt(-0.5f, -0.2f), rect = false)
        assertEquals(Pt(0f, 0f), r.tl)
    }

    @Test fun cornerDragThatWouldFoldThePolygonIsRefused() {
        // tl dragged past br would make a crossed shape
        val r = CropGeometry.dragCorner(q, 0, Pt(0.95f, 0.95f), rect = false)
        assertTrue(CropGeometry.isValid(r))
        assertEquals(q.tl, r.tl)
    }

    @Test fun rectangleCornerDragKeepsARectangleAndAMinimumSize() {
        val r = CropGeometry.dragCorner(q, 2, Pt(0.6f, 0.7f), rect = true)
        assertQuad(Quad.rect(0.1f, 0.1f, 0.6f, 0.7f), r)
        val tiny = CropGeometry.dragCorner(q, 2, Pt(0.05f, 0.05f), rect = true)
        assertTrue(tiny.br.x - tiny.tl.x >= CropGeometry.MIN_SIDE - 1e-4f)
        assertTrue(tiny.br.y - tiny.tl.y >= CropGeometry.MIN_SIDE - 1e-4f)
    }

    @Test fun edgeDragMovesBothEndsOfThatSide() {
        val r = CropGeometry.dragEdge(q, 0, Pt(0f, 0.05f), rect = false)
        assertEquals(0.15f, r.tl.y, 1e-4f); assertEquals(0.15f, r.tr.y, 1e-4f)
        assertEquals(q.br, r.br); assertEquals(q.bl, r.bl)
    }

    @Test fun rectangleEdgeDragOnlyMovesAlongItsNormal() {
        val r = CropGeometry.dragEdge(q, 1, Pt(-0.2f, 0.3f), rect = true)
        assertQuad(Quad.rect(0.1f, 0.1f, 0.7f, 0.9f), r)
    }

    @Test fun edgeDragStopsAtTheImageBorder() {
        val r = CropGeometry.dragEdge(q, 3, Pt(-0.5f, 0f), rect = false)
        assertEquals(0f, r.tl.x, 1e-4f); assertEquals(0f, r.bl.x, 1e-4f)
    }

    @Test fun movingTheWholeCropStaysInsideTheImage() {
        val r = CropGeometry.translate(q, Pt(0.5f, -0.5f))
        assertQuad(Quad(Pt(0.2f, 0f), Pt(1f, 0f), Pt(1f, 0.8f), Pt(0.2f, 0.8f)), r)
    }

    @Test fun validityRejectsConcaveCrossedAndTinyShapes() {
        assertTrue(CropGeometry.isValid(q))
        assertFalse(CropGeometry.isValid(Quad(Pt(0.1f, 0.1f), Pt(0.9f, 0.9f), Pt(0.9f, 0.1f), Pt(0.1f, 0.9f)))) // crossed
        assertFalse(CropGeometry.isValid(Quad(Pt(0.1f, 0.1f), Pt(0.9f, 0.1f), Pt(0.2f, 0.2f), Pt(0.1f, 0.9f)))) // concave
        assertFalse(CropGeometry.isValid(Quad.rect(0.5f, 0.5f, 0.51f, 0.51f))) // tiny
    }

    @Test fun nudgeMovesACornerForTalkBack() {
        val r = CropGeometry.dragCorner(q, 1, Pt(q.tr.x + 0.02f, q.tr.y), rect = false)
        assertEquals(0.92f, r.tr.x, 1e-4f)
    }

    @Test fun boundingRectOfAQuad() {
        val t = Quad(Pt(0.2f, 0.1f), Pt(0.8f, 0.15f), Pt(0.85f, 0.9f), Pt(0.15f, 0.85f))
        assertQuad(Quad.rect(0.15f, 0.1f, 0.85f, 0.9f), CropGeometry.boundingRect(t))
    }
}
