package com.iloveyoupdf.app.scan

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.net.Uri
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Turns a picked or scanned image into the page that goes in the PDF: crop (4 corners with
 * perspective correction, or a plain rectangle) → rotate → filter → downscale. Plain
 * android.graphics, so no OpenCV in the APK.
 */
object ScanImageProcessor {

    /** Decodes [uri] at most [maxSide] px on the long side, honouring EXIF rotation. */
    fun decode(context: Context, uri: Uri, maxSide: Int = 2400): Bitmap? =
        runCatching { decodeOrThrow(context, uri, maxSide) }.getOrNull()

    /**
     * Like [decode], but says why it failed ([ScanFailure]). With `inJustDecodeBounds` the decoder
     * always returns null (it only fills the options), so the size is read from [bounds], never from
     * the return value: treating that null as "unreadable" made every camera and gallery image fail
     * (v0.9.1: "Não foi possível abrir ou gerar as imagens"). Out of memory → retried at half size.
     */
    fun decodeOrThrow(context: Context, uri: Uri, maxSide: Int = 2400): Bitmap {
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        val opened = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds); true }
        if (opened != true) throw ScanFailure(ScanFailure.Kind.READ, "no input stream")
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw ScanFailure(ScanFailure.Kind.FORMAT, "mime=${bounds.outMimeType}")
        var sample = 1
        while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
        var bmp: Bitmap? = null
        var lastOom: OutOfMemoryError? = null
        while (bmp == null && sample <= 64) {
            try {
                bmp = resolver.openInputStream(uri)?.use {
                    BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
                } ?: throw ScanFailure(ScanFailure.Kind.FORMAT, "mime=${bounds.outMimeType}")
            } catch (e: OutOfMemoryError) {
                lastOom = e; sample *= 2
            }
        }
        if (bmp == null) throw ScanFailure(ScanFailure.Kind.MEMORY, "decode ${bounds.outWidth}x${bounds.outHeight}", lastOom)
        val degrees = runCatching {
            resolver.openInputStream(uri)?.use { androidx.exifinterface.media.ExifInterface(it).rotationDegrees }
        }.getOrNull() ?: 0
        return if (degrees == 0) bmp else rotate(bmp, degrees)
    }

    fun apply(src: Bitmap, edit: PageEdit, quality: ImageQuality = ImageQuality.HIGH): Bitmap {
        var out = if (edit.crop.isFull) src else warp(src, edit.crop)
        if (edit.rotation != 0) out = rotate(out, edit.rotation)
        out = enhance(out, edit)
        out = filter(out, edit.filter)
        val scale = quality.scaleFor(out.width, out.height)
        if (scale < 1f) {
            out = Bitmap.createScaledBitmap(out, (out.width * scale).roundToInt(), (out.height * scale).roundToInt(), true)
        }
        return out
    }

    /** Mode and cleanups ([ScanEnhance]) on the pixels; order: pen, moiré, creases, bleed, slide levels. */
    fun enhance(src: Bitmap, edit: PageEdit): Bitmap {
        if (edit.mode == ScanMode.DOCUMENT && edit.cleanups.isEmpty()) return src
        val w = src.width; val h = src.height
        val px = IntArray(w * h)
        src.getPixels(px, 0, w, 0, 0, w, h)
        if (Cleanup.SHADOWS in edit.cleanups) ScanModesLogic.removeShadowsAndFingers(px, w, h)
        if (edit.mode == ScanMode.EXAM) ScanEnhance.removeHandwriting(px, w, h)
        if (Cleanup.MOIRE in edit.cleanups) ScanEnhance.removeMoire(px, w, h)
        if (Cleanup.BLEED_THROUGH in edit.cleanups) ScanEnhance.removeBleedThrough(px, w, h)
        else if (Cleanup.CREASES in edit.cleanups) ScanEnhance.removeCreases(px, w, h)
        if (edit.mode == ScanMode.SLIDES) ScanEnhance.stretchContrast(px)
        if (edit.mode == ScanMode.RECEIPT) ScanModesLogic.receipt(px, w, h)
        if (edit.mode == ScanMode.WHITEBOARD) ScanModesLogic.whiteboard(px, w, h)
        val out = if (edit.mode == ScanMode.BOOK) ScanModesLogic.flattenCurl(px, w, h) else px
        return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { setPixels(out, 0, w, 0, 0, w, h) }
    }

    /** An open-book photo as its two pages (left, right), split at the spine. */
    fun splitBook(src: Bitmap): List<Bitmap> {
        val w = src.width; val h = src.height
        val px = IntArray(w * h)
        src.getPixels(px, 0, w, 0, 0, w, h)
        // the spread's curvature is already reduced (apply); here each side's perspective
        return ScanModesLogic.splitBook(px, w, h).filter { it.last > it.first }.map { r ->
            val hw = r.last - r.first + 1
            val side = BookPages.flattenSides(ScanModesLogic.cropColumns(px, w, h, r), hw, h)
            Bitmap.createBitmap(hw, h, Bitmap.Config.ARGB_8888).apply { setPixels(side, 0, hw, 0, 0, hw, h) }
        }
    }

    /** Front and back of a card composed on one A4-shaped white sheet, real size (150 dpi). */
    fun idCardSheet(cards: List<Bitmap>): Bitmap {
        val pageW = 595.28f; val pageH = 841.89f
        val k = 150f / 72f
        val out = Bitmap.createBitmap((pageW * k).roundToInt(), (pageH * k).roundToInt(), Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out).apply { drawColor(android.graphics.Color.WHITE) }
        val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        cards.take(2).forEachIndexed { i, card ->
            val slot = IdCardLayout.slots(pageW, pageH, card.width, card.height)[i]
            val top = pageH - slot.bottom - slot.height
            val dst = android.graphics.RectF(slot.left * k, top * k, (slot.left + slot.width) * k, (top + slot.height) * k)
            canvas.drawBitmap(card, null, dst, paint)
        }
        return out
    }

    /** The slide / screen in [src], as a crop, when one stands out. */
    fun detectScreen(src: Bitmap): Quad? {
        val w = src.width; val h = src.height
        val px = IntArray(w * h)
        src.getPixels(px, 0, w, 0, 0, w, h)
        return ScanEnhance.findScreen(px, w, h)
    }

    /** The page in [src] (or, failing that, a bright screen), as a crop; null when none stands out. */
    fun detectPage(src: Bitmap): Quad? {
        val w = src.width; val h = src.height
        val px = IntArray(w * h)
        src.getPixels(px, 0, w, 0, 0, w, h)
        return DocumentDetect.find(px, w, h) ?: ScanEnhance.findScreen(px, w, h)
    }

    fun rotate(src: Bitmap, degrees: Int): Bitmap =
        Bitmap.createBitmap(src, 0, 0, src.width, src.height, Matrix().apply { postRotate(degrees.toFloat()) }, true)

    /** Maps the normalized [quad] of [src] onto an upright rectangle (perspective correction). */
    fun warp(src: Bitmap, quad: Quad): Bitmap {
        val q = quad.scaled(src.width.toFloat(), src.height.toFloat())
        val (w, h) = q.outputSize()
        val from = q.points.flatMap { listOf(it.x, it.y) }.toFloatArray()
        val to = floatArrayOf(0f, 0f, w.toFloat(), 0f, w.toFloat(), h.toFloat(), 0f, h.toFloat())
        val matrix = Matrix().apply { setPolyToPoly(from, 0, to, 0, 4) }
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(out).apply {
            drawColor(android.graphics.Color.WHITE)
            drawBitmap(src, matrix, Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
        }
        return out
    }

    fun colorMatrix(filter: ScanFilter): ColorMatrix? = when (filter) {
        ScanFilter.ORIGINAL -> null
        ScanFilter.GRAYSCALE -> ColorMatrix().apply { setSaturation(0f) }
        ScanFilter.ENHANCED -> ColorMatrix().apply {
            setSaturation(1.45f)
            postConcat(contrast(1.25f, 12f))
        }
        ScanFilter.BLACK_WHITE -> ColorMatrix().apply {
            setSaturation(0f)
            postConcat(contrast(2.6f, 40f))
        }
    }

    private fun contrast(c: Float, brightness: Float): ColorMatrix {
        val t = (1f - c) * 128f + brightness
        return ColorMatrix(floatArrayOf(c, 0f, 0f, 0f, t, 0f, c, 0f, 0f, t, 0f, 0f, c, 0f, t, 0f, 0f, 0f, 1f, 0f))
    }

    fun filter(src: Bitmap, filter: ScanFilter): Bitmap {
        val cm = colorMatrix(filter) ?: return src
        val out = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        Canvas(out).drawBitmap(src, 0f, 0f, Paint().apply { colorFilter = ColorMatrixColorFilter(cm) })
        return out
    }
}
