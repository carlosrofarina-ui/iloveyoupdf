package com.iloveyoupdf.app.scan

import com.kyant.pdfcore.searchable.InvisibleWord

/** Small helpers around the OCR words written into scanned PDFs. */
object OcrText {
    /** The base-14 Helvetica (WinAnsi) can't encode other glyphs: keep Latin-1, others become spaces. */
    fun latin1(text: String): String =
        buildString { text.forEach { ch -> append(if (ch.code in 32..255 && ch.code !in 127..159) ch else ' ') } }.trim()

    /** Reading-order plain text of one page: words grouped into lines by their vertical centre. */
    fun plainText(words: List<InvisibleWord>): String {
        if (words.isEmpty()) return ""
        val lines = mutableListOf<MutableList<InvisibleWord>>()
        for (w in words.sortedBy { (it.top + it.bottom) / 2 }) {
            val c = (w.top + w.bottom) / 2
            val line = lines.lastOrNull()
            val lc = line?.let { l -> l.map { (it.top + it.bottom) / 2 }.average().toFloat() }
            val h = (w.bottom - w.top).coerceAtLeast(0.001f)
            if (line != null && lc != null && kotlin.math.abs(c - lc) < h * 0.6f) line.add(w) else lines.add(mutableListOf(w))
        }
        return lines.joinToString("\n") { l -> l.sortedBy { it.left }.joinToString(" ") { it.text } }
    }
}
