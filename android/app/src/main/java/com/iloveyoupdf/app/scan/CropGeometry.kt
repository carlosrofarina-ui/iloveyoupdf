package com.iloveyoupdf.app.scan

import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * The crop editor's geometry, in normalized (0..1) image coordinates: what a touch grabs, how a
 * corner / side / the whole outline moves, and which outlines are allowed (inside the image,
 * convex, not tiny). Pure Kotlin so it is unit-tested without a device.
 *
 * Sides are numbered like the corners, clockwise: 0 top (tl→tr), 1 right, 2 bottom, 3 left.
 */
object CropGeometry {
    /** Smallest side of a rectangle crop, and the smallest allowed area (as a share of the image). */
    const val MIN_SIDE = 0.05f
    const val MIN_AREA = MIN_SIDE * MIN_SIDE

    sealed interface Grab {
        data class Corner(val index: Int) : Grab
        data class Edge(val index: Int) : Grab
        data object Body : Grab
        data object None : Grab
    }

    private fun Pt.clamped() = Pt(x.coerceIn(0f, 1f), y.coerceIn(0f, 1f))

    fun edgeMid(q: Quad, i: Int): Pt {
        val a = q.points[i]; val b = q.points[(i + 1) % 4]
        return Pt((a.x + b.x) / 2, (a.y + b.y) / 2)
    }

    /**
     * What a touch at [touch] (pixels, in an image drawn [w] x [h]) grabs: the nearest corner
     * within [radius] px, else the nearest side handle within [radius], else the inside of the
     * outline (move it all). Corners win so a small crop never loses its corners to its sides.
     */
    fun grab(q: Quad, touch: Pt, w: Float, h: Float, radius: Float): Grab {
        fun d(p: Pt) = hypot(p.x * w - touch.x, p.y * h - touch.y)
        val corner = (0..3).minBy { d(q.points[it]) }
        if (d(q.points[corner]) <= radius) return Grab.Corner(corner)
        val edge = (0..3).minBy { d(edgeMid(q, it)) }
        if (d(edgeMid(q, edge)) <= radius) return Grab.Edge(edge)
        if (contains(q, Pt(touch.x / w, touch.y / h))) return Grab.Body
        return Grab.None
    }

    fun contains(q: Quad, p: Pt): Boolean {
        var c = false
        val pts = q.points
        for (i in pts.indices) {
            val a = pts[i]; val b = pts[(i + 3) % 4]
            if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c
        }
        return c
    }

    fun area(q: Quad): Float {
        val p = q.points
        var s = 0f
        for (i in 0..3) { val a = p[i]; val b = p[(i + 1) % 4]; s += a.x * b.y - b.x * a.y }
        return abs(s) / 2
    }

    /** Convex (no fold, no dent), inside the image and not tiny. */
    fun isValid(q: Quad): Boolean {
        val p = q.points
        if (p.any { it.x < 0f || it.x > 1f || it.y < 0f || it.y > 1f }) return false
        var sign = 0
        for (i in 0..3) {
            val a = p[i]; val b = p[(i + 1) % 4]; val c = p[(i + 2) % 4]
            val cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
            if (abs(cross) < 1e-7f) return false
            val s = if (cross > 0) 1 else -1
            if (sign == 0) sign = s else if (s != sign) return false
        }
        return area(q) >= MIN_AREA
    }

    fun boundingRect(q: Quad): Quad {
        val xs = q.points.map { it.x }; val ys = q.points.map { it.y }
        return Quad.rect(xs.min(), ys.min(), xs.max(), ys.max())
    }

    private fun Quad.with(i: Int, p: Pt) = when (i) { 0 -> copy(tl = p); 1 -> copy(tr = p); 2 -> copy(br = p); else -> copy(bl = p) }

    /**
     * Corner [i] to [p] (clamped to the image). Free mode refuses a move that would fold or dent
     * the outline (the corner stays where it was); rectangle mode moves the neighbours along and
     * keeps at least [MIN_SIDE] to the opposite corner.
     */
    fun dragCorner(q: Quad, i: Int, p: Pt, rect: Boolean): Quad {
        val c = p.clamped()
        if (!rect) return q.with(i, c).takeIf { isValid(it) } ?: q
        val o = q.points[(i + 2) % 4]
        val left = i == 0 || i == 3
        val top = i == 0 || i == 1
        val x = if (left) min(c.x, o.x - MIN_SIDE).coerceAtLeast(0f) else max(c.x, o.x + MIN_SIDE).coerceAtMost(1f)
        val y = if (top) min(c.y, o.y - MIN_SIDE).coerceAtLeast(0f) else max(c.y, o.y + MIN_SIDE).coerceAtMost(1f)
        return Quad.rect(min(x, o.x), min(y, o.y), max(x, o.x), max(y, o.y))
    }

    /**
     * Side [i] moved by [d]. Free mode slides both of its corners (stopping at the image border);
     * rectangle mode only moves the side outward or inward, along its normal.
     */
    fun dragEdge(q: Quad, i: Int, d: Pt, rect: Boolean): Quad {
        if (rect) {
            val b = boundingRect(q)
            var l = b.tl.x; var t = b.tl.y; var r = b.br.x; var bt = b.br.y
            when (i) {
                0 -> t = (t + d.y).coerceIn(0f, bt - MIN_SIDE)
                1 -> r = (r + d.x).coerceIn(l + MIN_SIDE, 1f)
                2 -> bt = (bt + d.y).coerceIn(t + MIN_SIDE, 1f)
                else -> l = (l + d.x).coerceIn(0f, r - MIN_SIDE)
            }
            return Quad.rect(l, t, r, bt)
        }
        val a = q.points[i]; val b = q.points[(i + 1) % 4]
        val dx = d.x.coerceIn(-min(a.x, b.x), 1f - max(a.x, b.x))
        val dy = d.y.coerceIn(-min(a.y, b.y), 1f - max(a.y, b.y))
        val moved = q.with(i, Pt(a.x + dx, a.y + dy)).with((i + 1) % 4, Pt(b.x + dx, b.y + dy))
        return moved.takeIf { isValid(it) } ?: q
    }

    /** The whole outline moved by [d], stopping at the image border. */
    fun translate(q: Quad, d: Pt): Quad {
        val xs = q.points.map { it.x }; val ys = q.points.map { it.y }
        val dx = d.x.coerceIn(-xs.min(), 1f - xs.max())
        val dy = d.y.coerceIn(-ys.min(), 1f - ys.max())
        return Quad(Pt(q.tl.x + dx, q.tl.y + dy), Pt(q.tr.x + dx, q.tr.y + dy), Pt(q.br.x + dx, q.br.y + dy), Pt(q.bl.x + dx, q.bl.y + dy))
    }
}
