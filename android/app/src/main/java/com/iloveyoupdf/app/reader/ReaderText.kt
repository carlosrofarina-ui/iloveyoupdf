package com.iloveyoupdf.app.reader

import kotlin.math.abs

/** One text line of a PDF page, in page coordinates (any unit; only proportions matter). */
data class ReflowLine(
    val text: String,
    val left: Float,
    val top: Float,
    val right: Float,
    val bottom: Float,
    val bold: Boolean = false,
)

enum class BlockKind { HEADING, PARAGRAPH }

/** A refluxed block (heading or paragraph) of [page]. */
data class ReflowBlock(val page: Int, val kind: BlockKind, val text: String)

/** Rebuilds headings and paragraphs from the lines of one page, using line height and gaps. */
object Reflow {
    fun page(page: Int, lines: List<ReflowLine>): List<ReflowBlock> {
        val ls = lines.filter { it.text.isNotBlank() }.sortedWith(compareBy({ it.top }, { it.left }))
        if (ls.isEmpty()) return emptyList()
        val heights = ls.map { (it.bottom - it.top).coerceAtLeast(0.0001f) }
        val median = heights.sorted()[heights.size / 2]
        val maxRight = ls.maxOf { it.right }
        val width = (maxRight - ls.minOf { it.left }).coerceAtLeast(0.0001f)

        fun isHeading(i: Int): Boolean {
            val l = ls[i]
            return heights[i] >= median * 1.3f || (l.bold && l.text.trim().length <= 80 && !l.text.trim().endsWith("."))
        }

        val out = mutableListOf<ReflowBlock>()
        val buf = StringBuilder()
        var kind = BlockKind.PARAGRAPH
        fun flush() {
            val t = buf.toString().replace(Regex("\\s+"), " ").trim()
            if (t.isNotEmpty()) out += ReflowBlock(page, kind, t)
            buf.clear()
        }
        for (i in ls.indices) {
            val l = ls[i]
            val k = if (isHeading(i)) BlockKind.HEADING else BlockKind.PARAGRAPH
            val text = l.text.trim()
            if (i > 0) {
                val p = ls[i - 1]
                val gap = l.top - p.bottom
                val pText = p.text.trim()
                val shortEnd = p.right < maxRight - width * 0.15f && pText.lastOrNull() in END_PUNCT
                val newBlock = k != kind || gap > median * 0.8f ||
                    abs(heights[i] - heights[i - 1]) > median * 0.2f || shortEnd
                if (newBlock) flush()
                else if (buf.endsWith("-") && text.firstOrNull()?.isLowerCase() == true) buf.setLength(buf.length - 1)
                else buf.append(' ')
            }
            kind = k
            buf.append(text)
        }
        flush()
        return out
    }

    private val END_PUNCT = setOf('.', '!', '?', ':', '…', '"', '”', ')')
}

/** Sentence splitter for pt/es/en that keeps common abbreviations together. */
object Sentences {
    private val ABBREV = setOf(
        "sr", "sra", "srta", "dr", "dra", "prof", "profa", "etc", "ex", "p", "pp", "pág", "págs", "art", "arts",
        "mr", "mrs", "ms", "vs", "e.g", "i.e", "no", "nº", "n", "fig", "cap", "vol", "ed", "av", "st", "jr", "inc", "ltda",
    )

    /** Ranges (inclusive) of each sentence in [text], trimmed. */
    fun split(text: String): List<IntRange> {
        val out = mutableListOf<IntRange>()
        var start = 0
        var i = 0
        fun add(endExclusive: Int) {
            var s = start
            var e = endExclusive
            while (s < e && text[s].isWhitespace()) s++
            while (e > s && text[e - 1].isWhitespace()) e--
            if (e > s) out += s until e
        }
        while (i < text.length) {
            val c = text[i]
            if (c == '.' || c == '!' || c == '?' || c == '…') {
                var end = i + 1
                while (end < text.length && text[end] in ".!?…\"”')") end++
                val atEnd = end >= text.length
                val followedBySpace = !atEnd && text[end].isWhitespace()
                if ((atEnd || followedBySpace) && !(c == '.' && isAbbreviation(text, i))) {
                    add(end)
                    start = end
                }
                i = end
            } else i++
        }
        add(text.length)
        return out
    }

    private fun isAbbreviation(text: String, dot: Int): Boolean {
        var s = dot
        while (s > 0 && !text[s - 1].isWhitespace()) s--
        val word = text.substring(s, dot).lowercase().trimStart('(', '"', '“')
        if (word.length == 1 && word[0].isLetter()) return true // initial: "J. Silva"
        return word in ABBREV
    }
}

/** Very small stop-word vote between Portuguese, Spanish and English. */
object LanguageGuess {
    private val PT = setOf("não", "que", "de", "os", "as", "um", "uma", "com", "para", "pelas", "pelo", "também", "é", "são", "do", "da", "dos", "das", "em", "foi", "tem")
    private val ES = setOf("el", "los", "las", "que", "de", "un", "una", "con", "para", "por", "también", "es", "son", "del", "y", "fue", "muy", "no", "en")
    private val EN = setOf("the", "and", "of", "to", "is", "was", "not", "by", "it", "has", "with", "for", "that", "are", "this", "no", "in")

    fun guess(text: String): String? {
        val words = text.lowercase().split(Regex("[^\\p{L}]+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return null
        val scores = mapOf("pt" to words.count { it in PT }, "es" to words.count { it in ES }, "en" to words.count { it in EN })
        val best = scores.maxByOrNull { it.value } ?: return null
        return if (best.value == 0) null else best.key
    }
}

/** One spoken unit: a sentence of [block] at [start, end) of its text. */
data class Utterance(val page: Int, val block: Int, val start: Int, val end: Int, val text: String)

fun buildUtterances(blocks: List<ReflowBlock>): List<Utterance> = buildList {
    blocks.forEachIndexed { bi, b ->
        Sentences.split(b.text).forEach { r -> add(Utterance(b.page, bi, r.first, r.last + 1, b.text.substring(r.first, r.last + 1))) }
    }
}

/** First utterance on [page] or later; the last one when the page is past the end. */
fun firstUtteranceOnPage(list: List<Utterance>, page: Int): Int =
    list.indexOfFirst { it.page >= page }.takeIf { it >= 0 } ?: (list.size - 1).coerceAtLeast(0)

object SpeechRates {
    val steps = listOf(0.75f, 1f, 1.25f, 1.5f, 2f)
    fun next(current: Float): Float = steps.firstOrNull { it > current + 0.01f } ?: steps.first()
}
