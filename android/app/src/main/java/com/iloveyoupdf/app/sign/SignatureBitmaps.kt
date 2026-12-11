package com.iloveyoupdf.app.sign

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/** Builds transparent signature PNGs from strokes, typed text or a photo of a signature. */
object SignatureBitmaps {

    /** [strokes] in pixels of a pad [padW] × [padH]; trimmed to the ink. */
    fun fromStrokes(strokes: List<List<Pair<Float, Float>>>, padW: Int, padH: Int, color: Int, width: Float): Bitmap? {
        if (strokes.none { it.isNotEmpty() } || padW <= 0 || padH <= 0) return null
        val bmp = Bitmap.createBitmap(padW, padH, Bitmap.Config.ARGB_8888)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color; style = Paint.Style.STROKE; strokeWidth = width
            strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
        }
        val c = Canvas(bmp)
        for (s in strokes) {
            if (s.size == 1) { c.drawPoint(s[0].first, s[0].second, paint); continue }
            val path = Path().apply { moveTo(s[0].first, s[0].second); s.drop(1).forEach { lineTo(it.first, it.second) } }
            c.drawPath(path, paint)
        }
        return trim(bmp, pad = ceil(width).toInt())
    }

    /** A typed signature in a script-like face. */
    fun fromText(text: String, color: Int, typeface: Typeface = Typeface.create("cursive", Typeface.ITALIC)): Bitmap? {
        if (text.isBlank()) return null
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color; textSize = 160f; this.typeface = typeface }
        val fm = paint.fontMetrics
        val w = ceil(paint.measureText(text)).toInt() + 40
        val h = ceil(fm.descent - fm.ascent).toInt() + 40
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(bmp).drawText(text, 20f, 20f - fm.ascent, paint)
        return trim(bmp, pad = 8)
    }

    /** A photo or scan of a signature: the light paper becomes transparent, the ink stays. */
    fun fromImage(src: Bitmap, threshold: Int = 200): Bitmap? {
        val scale = min(1f, 1200f / max(src.width, src.height))
        val img = if (scale < 1f) Bitmap.createScaledBitmap(src, (src.width * scale).toInt(), (src.height * scale).toInt(), true) else src
        val px = IntArray(img.width * img.height)
        img.getPixels(px, 0, img.width, 0, 0, img.width, img.height)
        for (i in px.indices) {
            val c = px[i]
            val lum = (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000
            val a = if (Color.alpha(c) == 0 || lum >= threshold) 0 else ((threshold - lum) * 255 / threshold * 2).coerceIn(60, 255)
            px[i] = Color.argb(a, Color.red(c), Color.green(c), Color.blue(c))
        }
        val out = Bitmap.createBitmap(img.width, img.height, Bitmap.Config.ARGB_8888)
        out.setPixels(px, 0, img.width, 0, 0, img.width, img.height)
        return trim(out, pad = 6)
    }

    /** Crops away fully transparent borders (null when nothing is left). */
    fun trim(src: Bitmap, pad: Int = 0): Bitmap? {
        val w = src.width; val h = src.height
        val px = IntArray(w * h)
        src.getPixels(px, 0, w, 0, 0, w, h)
        var l = w; var t = h; var r = -1; var b = -1
        for (y in 0 until h) for (x in 0 until w) if (Color.alpha(px[y * w + x]) > 8) {
            if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y
        }
        if (r < 0) return null
        l = max(0, l - pad); t = max(0, t - pad); r = min(w - 1, r + pad); b = min(h - 1, b + pad)
        return Bitmap.createBitmap(src, l, t, r - l + 1, b - t + 1)
    }
}
