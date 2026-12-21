package com.iloveyoupdf.app.scan

import kotlin.math.min

/** A page size in PDF points. */
data class PageSize(val width: Float, val height: Float)

/** A box in PDF coordinates (origin bottom-left, y up). */
data class Box(val left: Float, val bottom: Float, val right: Float, val top: Float) {
    val width get() = right - left
    val height get() = top - bottom
}

enum class PageFormat {
    A4, LETTER,
    /** The page takes the image's own aspect ratio (plus the watermark band). */
    FIT;

    /** The page for an image of [imageW] × [imageH] pixels; landscape images get a landscape page. */
    fun pageSize(imageW: Int, imageH: Int): PageSize {
        val landscape = imageW > imageH
        fun orient(w: Float, h: Float) = if (landscape) PageSize(h, w) else PageSize(w, h)
        return when (this) {
            A4 -> orient(595.28f, 841.89f)
            LETTER -> orient(612f, 792f)
            FIT -> WatermarkLayout.fitPage(imageW, imageH)
        }
    }
}

/** The content box ends above the transparent logo. */
data class WatermarkLayout(val margin: Float, val height: Float, val logo: Box, val content: Box) {
    companion object {
        const val HEIGHT_RATIO = 0.03f
        const val MARGIN_RATIO = 0.03f
        const val ASPECT = 2100f / 396f

        fun compute(size: PageSize): WatermarkLayout {
            val m = MARGIN_RATIO * min(size.width, size.height)
            val h = minOf(size.height * HEIGHT_RATIO, size.width * 0.30f / ASPECT, 30f)
            val logo = Box(size.width - m - h * ASPECT, m, size.width - m, m + h)
            return WatermarkLayout(m, h, logo, Box(m, logo.top + m / 2, size.width - m, size.height - m))
        }

        /** FIT page: 595 pt wide (842 for landscape), tall enough for the image plus the band. */
        internal fun fitPage(imageW: Int, imageH: Int): PageSize {
            val w = if (imageW > imageH) 841.89f else 595.28f
            var h = w * imageH / imageW
            repeat(8) { // margin and band depend on the height: settle the fixed point
                val m = MARGIN_RATIO * min(w, h)
                val contentH = (w - 2 * m) * imageH / imageW
                h = contentH + 2.5f * m + compute(PageSize(w, h)).height
            }
            return PageSize(w, h)
        }

        /** The largest rectangle with the image's aspect ratio, centred in [box]. */
        fun fit(imageW: Int, imageH: Int, box: Box): Box {
            val scale = min(box.width / imageW, box.height / imageH)
            val w = imageW * scale
            val h = imageH * scale
            val left = box.left + (box.width - w) / 2f
            val bottom = box.bottom + (box.height - h) / 2f
            return Box(left, bottom, left + w, bottom + h)
        }
    }
}
