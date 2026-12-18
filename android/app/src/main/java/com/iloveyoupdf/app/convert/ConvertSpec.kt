package com.iloveyoupdf.app.convert

/**
 * The on-device image conversions; mirrors web/src/lib/convert (spec.ts, pages.ts, svg.ts) so the
 * app and the site name, select and build outputs the same way.
 */
enum class InKind { HEIC, WEBP, PDF }
enum class OutKind(val ext: String, val mime: String) {
    PDF("pdf", "application/pdf"), JPG("jpg", "image/jpeg"), PNG("png", "image/png"), SVG("svg", "image/svg+xml")
}

data class ConvertSpec(val from: InKind, val to: OutKind, val combine: Boolean = false, val pages: Boolean = false)

object Convert {
    /** tiff-to-pdf isn't here: Android can't decode TIFF, so the app sends it to the server (Stirling). */
    val SPECS: Map<String, ConvertSpec> = mapOf(
        "heic-to-pdf" to ConvertSpec(InKind.HEIC, OutKind.PDF, combine = true),
        "heic-to-jpg" to ConvertSpec(InKind.HEIC, OutKind.JPG),
        "webp-to-pdf" to ConvertSpec(InKind.WEBP, OutKind.PDF, combine = true),
        "webp-to-png" to ConvertSpec(InKind.WEBP, OutKind.PNG),
        "pdf-to-png" to ConvertSpec(InKind.PDF, OutKind.PNG, pages = true),
        "pdf-to-svg" to ConvertSpec(InKind.PDF, OutKind.SVG, pages = true),
    )

    /** "" / "all" = every page; "1-3,5", "4-", "3-1"; null when out of range or unreadable. */
    fun parsePages(spec: String, count: Int): List<Int>? {
        val s = spec.trim().lowercase()
        if (s.isEmpty() || s == "all") return (1..count).toList()
        val out = LinkedHashSet<Int>()
        for (raw in s.split(Regex("[,;\\s]+"))) {
            if (raw.isEmpty()) continue
            val m = Regex("^(\\d+)(?:-(\\d*))?$").find(raw) ?: return null
            val a = m.groupValues[1].toIntOrNull() ?: return null
            val bText = m.groups[2]?.value
            val b = when { bText == null -> a; bText.isEmpty() -> count; else -> bText.toIntOrNull() ?: return null }
            if (a < 1 || b < 1 || a > count || b > count) return null
            if (a <= b) (a..b).forEach { out += it } else (a downTo b).forEach { out += it }
        }
        return out.toList().ifEmpty { null }
    }

    fun outName(name: String, ext: String, page: Int? = null): String {
        val base = name.replace(Regex("\\.[^.]+$"), "").ifEmpty { "file" }
        return "$base${page?.let { "-$it" } ?: ""}.$ext"
    }

    /** A text run in page space: top-left origin (y down), baseline at [y], advance [width], font [size]. */
    data class TextRun(val str: String, val x: Float, val y: Float, val size: Float, val width: Float)

    private fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
    private fun n(x: Float): String {
        val r = Math.round(x * 10000.0) / 10000.0
        return if (r == Math.floor(r)) r.toLong().toString() else r.toString()
    }

    /** The page as an embedded image plus the real text on top (transparent, selectable), like the site. */
    fun pageSvg(width: Float, height: Float, image: String, texts: List<TextRun>): String {
        val runs = texts.filter { it.str.isNotBlank() }.joinToString("") { t ->
            val k = if (t.size > 0f) t.size else 1f
            "<text transform=\"matrix(${n(k)} 0 0 ${n(k)} ${n(t.x)} ${n(t.y)})\" font-size=\"1\" textLength=\"${n(t.width / k)}\" lengthAdjust=\"spacingAndGlyphs\">${esc(t.str)}</text>"
        }
        return buildString {
            append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
            append("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"${n(width)}pt\" height=\"${n(height)}pt\" viewBox=\"0 0 ${n(width)} ${n(height)}\">\n")
            append("<image href=\"${esc(image)}\" x=\"0\" y=\"0\" width=\"${n(width)}\" height=\"${n(height)}\" preserveAspectRatio=\"none\"/>\n")
            if (runs.isNotEmpty()) append("<g fill=\"transparent\" font-family=\"sans-serif\" xml:space=\"preserve\">$runs</g>\n")
            append("</svg>\n")
        }
    }

    /** Render scale for a page of w×h points at [dpi], capped so the bitmap stays within memory limits. */
    fun renderScale(w: Float, h: Float, dpi: Int, maxPixels: Long = 40_000_000L, maxSide: Int = 8192): Float {
        val want = dpi / 72f
        return minOf(want, maxSide / w, maxSide / h, kotlin.math.sqrt(maxPixels / (w.toDouble() * h)).toFloat())
    }
}
