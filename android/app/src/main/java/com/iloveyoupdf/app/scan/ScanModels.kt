package com.iloveyoupdf.app.scan

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Names of the files the scanner writes: iloveyoupdf.org-AAAA-MM-DD_HH-MM-SS[-NN].pdf / .zip */
object ScanNaming {
    /** Local date and time, with seconds. */
    private fun base(now: Date) = "iloveyoupdf.org-" + SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(now)

    /** [index] is 1-based in a batch (one PDF per image); null for a single PDF. */
    fun pdf(now: Date, index: Int? = null): String =
        base(now) + (index?.let { String.format(Locale.US, "-%02d", it) } ?: "") + ".pdf"

    fun zip(now: Date): String = base(now) + ".zip"
}

enum class ScanFilter { ORIGINAL, ENHANCED, GRAYSCALE, BLACK_WHITE }

/** What is being scanned: paper, a projected slide / screen, or a test whose pen answers are removed. */
enum class ScanMode {
    DOCUMENT, SLIDES, EXAM,
    /** Open book: each photo is split at the spine into two pages, curvature reduced. */
    BOOK,
    /** ID card: front and back (two photos) on one page, at real size. */
    ID_CARD,
    /** Receipt: faded thermal print made dark and legible. */
    RECEIPT,
    /** Whiteboard: board to white, glare removed, marker colours kept. */
    WHITEBOARD,
}

/** Optional cleanups, any combination, applied before the colour filter. */
enum class Cleanup {
    CREASES, BLEED_THROUGH, MOIRE,
    /** Hand / phone shadows and fingers holding the page. */
    SHADOWS,
}

enum class OutputMode { SINGLE_PDF, PDF_PER_IMAGE }

/** Downscale for smaller PDFs: longest image side and JPEG quality. */
enum class ImageQuality(val maxSide: Int, val jpeg: Float) {
    HIGH(Int.MAX_VALUE, 0.92f), MEDIUM(1600, 0.8f), LOW(1100, 0.6f);

    fun scaleFor(width: Int, height: Int): Float = min(1f, maxSide.toFloat() / max(width, height))
}

data class Pt(val x: Float, val y: Float)

/** Four corners, clockwise from top-left; in normalized (0..1) image coordinates for edits. */
data class Quad(val tl: Pt, val tr: Pt, val br: Pt, val bl: Pt) {
    val points get() = listOf(tl, tr, br, bl)

    val isFull get() = this == FULL

    fun scaled(w: Float, h: Float) = Quad(
        Pt(tl.x * w, tl.y * h), Pt(tr.x * w, tr.y * h), Pt(br.x * w, br.y * h), Pt(bl.x * w, bl.y * h)
    )

    /** Size of the straightened page: the longest of each pair of opposite edges. */
    fun outputSize(): Pair<Int, Int> {
        fun d(a: Pt, b: Pt) = hypot(a.x - b.x, a.y - b.y)
        val w = max(d(tl, tr), d(bl, br))
        val h = max(d(tl, bl), d(tr, br))
        return w.roundToInt().coerceAtLeast(1) to h.roundToInt().coerceAtLeast(1)
    }

    companion object {
        val FULL = Quad(Pt(0f, 0f), Pt(1f, 0f), Pt(1f, 1f), Pt(0f, 1f))

        /** An axis-aligned rectangle crop as a quad. */
        fun rect(left: Float, top: Float, right: Float, bottom: Float) =
            Quad(Pt(left, top), Pt(right, top), Pt(right, bottom), Pt(left, bottom))
    }
}

/** What the user did to one page; applied in order crop → rotate → filter. */
data class PageEdit(
    val crop: Quad = Quad.FULL,
    val rotation: Int = 0,
    val filter: ScanFilter = ScanFilter.ORIGINAL,
    val mode: ScanMode = ScanMode.DOCUMENT,
    val cleanups: Set<Cleanup> = emptySet(),
) {
    fun toggled(c: Cleanup) = copy(cleanups = if (c in cleanups) cleanups - c else cleanups + c)

    fun rotated() = copy(rotation = (rotation + 90) % 360)
}

data class ExportSettings(
    val format: PageFormat = PageFormat.A4,
    val quality: ImageQuality = ImageQuality.MEDIUM,
    val mode: OutputMode = OutputMode.SINGLE_PDF,
    /** Recognize the text on the device (ML Kit) and add it as an invisible, searchable layer. */
    val ocr: Boolean = true,
    /** Livro: each spread's pages right → left (Arabic, Hebrew, manga) instead of left → right. */
    val bookRightToLeft: Boolean = false,
)
