package com.iloveyoupdf.app.sign

/** A box in a page as shown on screen, normalized 0..1, origin top-left. */
data class NormRect(val x: Float, val y: Float, val w: Float, val h: Float)

/** A box in PDF user space (points, origin bottom-left, unrotated page). */
data class PdfRect(val x: Float, val y: Float, val width: Float, val height: Float)

/** A page's crop box (points) and its /Rotate (0, 90, 180, 270). */
data class PdfPageBox(val llx: Float, val lly: Float, val width: Float, val height: Float, val rotation: Int) {
    /** Width and height as the page is shown (a quarter turn swaps them). */
    val shownSize: Pair<Float, Float>
        get() = if (rotation % 180 != 0) height to width else width to height
}

enum class Handle { TOP_LEFT, TOP_RIGHT, BOTTOM_LEFT, BOTTOM_RIGHT }

/**
 * The coordinate conversions behind visual signing: screen pixels → normalized page box → PDF points,
 * plus moving and resizing a signature inside the page.
 */
object SignGeometry {
    const val MIN_W = 0.05f

    fun viewToNorm(left: Float, top: Float, width: Float, height: Float, viewW: Float, viewH: Float) =
        NormRect(left / viewW, top / viewH, width / viewW, height / viewH)

    /** Maps a box of the shown page to unrotated PDF user space (the /Rotate is clockwise). */
    fun toPdf(n: NormRect, page: PdfPageBox): PdfRect {
        val (sw, sh) = page.shownSize
        val x = n.x * sw; val y = n.y * sh; val w = n.w * sw; val h = n.h * sh
        val W = page.width; val H = page.height
        val r = when (((page.rotation % 360) + 360) % 360) {
            90 -> PdfRect(y, x, h, w)
            180 -> PdfRect(W - (x + w), y, w, h)
            270 -> PdfRect(W - (y + h), H - (x + w), h, w)
            else -> PdfRect(x, H - (y + h), w, h)
        }
        return r.copy(x = r.x + page.llx, y = r.y + page.lly)
    }

    /**
     * The `cm` matrix [a b c d e f] that draws a unit-square image into [r] so it reads upright once
     * the viewer applies the page's /Rotate.
     */
    fun imageMatrix(r: PdfRect, rotation: Int): FloatArray = when (((rotation % 360) + 360) % 360) {
        90 -> floatArrayOf(0f, r.height, -r.width, 0f, r.x + r.width, r.y)
        180 -> floatArrayOf(-r.width, 0f, 0f, -r.height, r.x + r.width, r.y + r.height)
        270 -> floatArrayOf(0f, -r.height, r.width, 0f, r.x, r.y + r.height)
        else -> floatArrayOf(r.width, 0f, 0f, r.height, r.x, r.y)
    }

    fun move(r: NormRect, dx: Float, dy: Float) = r.copy(
        x = (r.x + dx).coerceIn(0f, (1f - r.w).coerceAtLeast(0f)),
        y = (r.y + dy).coerceIn(0f, (1f - r.h).coerceAtLeast(0f)),
    )

    /**
     * Drags [handle] by ([dx], [dy]) keeping the signature's shape; the opposite corner stays put.
     * [pageAspect] is shown width ÷ shown height, so the shape is kept in points, not in 0..1 units.
     */
    fun resize(r: NormRect, handle: Handle, dx: Float, @Suppress("UNUSED_PARAMETER") dy: Float, pageAspect: Float): NormRect {
        val shape = r.w * pageAspect / r.h // width ÷ height, in points
        val left = handle == Handle.TOP_LEFT || handle == Handle.BOTTOM_LEFT
        val top = handle == Handle.TOP_LEFT || handle == Handle.TOP_RIGHT
        val anchorX = if (left) r.x + r.w else r.x
        val anchorY = if (top) r.y + r.h else r.y
        val roomW = if (left) anchorX else 1f - anchorX
        val roomH = if (top) anchorY else 1f - anchorY
        val maxW = minOf(roomW, roomH * shape / pageAspect)
        val w = (if (left) r.w - dx else r.w + dx).coerceIn(minOf(MIN_W, maxW), maxW)
        val h = w * pageAspect / shape
        return NormRect(if (left) anchorX - w else anchorX, if (top) anchorY - h else anchorY, w, h)
    }

    fun signedName(source: String?): String {
        val base = source?.substringBeforeLast('.')?.takeIf { it.isNotBlank() } ?: "documento"
        return "${base}_assinado.pdf"
    }
}
