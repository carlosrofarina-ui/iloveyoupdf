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

/**
 * Where the watermark (brand symbol + "iloveyoupdf.org") and the page image go. The watermark sits
 * bottom-right inside the safety margin, about 3% of the page height tall, at 60% opacity; the image
 * is kept in [content], above it, so the watermark never covers the scan.
 */
data class WatermarkLayout(
    val margin: Float,
    val height: Float,
    val symbol: Box,
    val text: Box,
    val fontSize: Float,
    val baseline: Float,
    val content: Box,
    val opacity: Float = OPACITY,
) {
    companion object {
        const val TEXT = "iloveyoupdf.org"
        const val OPACITY = 0.6f
        const val HEIGHT_RATIO = 0.03f
        const val MARGIN_RATIO = 0.03f
        /** Width ÷ height of res/drawable-nodpi/ilyp_watermark_symbol.png */
        const val SYMBOL_ASPECT = 192f / 169f
        /** Helvetica-Bold advance of TEXT in em (i l o v e y o u p d f . o r g). */
        private const val TEXT_EM = 7.501f
        private const val FONT_RATIO = 0.62f

        private fun margin(size: PageSize) = MARGIN_RATIO * min(size.width, size.height)

        fun compute(size: PageSize): WatermarkLayout {
            val m = margin(size)
            val h = size.height * HEIGHT_RATIO
            val fontSize = h * FONT_RATIO
            val textW = TEXT_EM * fontSize
            val gap = h * 0.25f
            val text = Box(size.width - m - textW, m, size.width - m, m + h)
            val symbolW = h * SYMBOL_ASPECT
            val symbol = Box(text.left - gap - symbolW, m, text.left - gap, m + h)
            // Baseline so the x-height sits centred on the symbol and descenders stay in the box.
            val baseline = m + (h - fontSize * 0.52f) / 2f
            val content = Box(m, m + h + m / 2f, size.width - m, size.height - m)
            return WatermarkLayout(m, h, symbol, text, fontSize, baseline, content)
        }

        /** FIT page: 595 pt wide (842 for landscape), tall enough for the image plus the band. */
        internal fun fitPage(imageW: Int, imageH: Int): PageSize {
            val w = if (imageW > imageH) 841.89f else 595.28f
            var h = w * imageH / imageW
            repeat(8) { // margin and band depend on the height: settle the fixed point
                val m = MARGIN_RATIO * min(w, h)
                val contentH = (w - 2 * m) * imageH / imageW
                h = (contentH + 2.5f * m) / (1f - HEIGHT_RATIO)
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
