package com.iloveyoupdf.app.clean

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mirrors web/tests/clean.test.ts: same thresholds, same results. */
class CleanLogicTest {
    private fun page(w: Int, h: Int, bg: Int = 255, paint: (Int, Int) -> Int?): IntArray =
        IntArray(w * h) { i -> val v = paint(i % w, i / w) ?: bg; (0xFF shl 24) or (v shl 16) or (v shl 8) or v }

    @Test fun `white page has no ink`() {
        assertEquals(0.0, CleanLogic.inkRatio(page(200, 260) { _, _ -> null }, 200, 260), 0.0)
    }

    @Test fun `scan noise stays blank at medium`() {
        var seed = 7L
        val rnd = { seed = (seed * 1103515245 + 12345) % (1L shl 31); seed.toDouble() / (1L shl 31) }
        val px = page(200, 260, 232) { x, y -> if (x < 4 || y < 5 || x >= 196) 30 else if (rnd() < 0.004) 40 else null }
        assertTrue(CleanLogic.isBlank(CleanLogic.inkRatio(px, 200, 260), 0, Sensitivity.MEDIUM))
    }

    @Test fun `a line of text is not blank`() {
        val px = page(200, 260) { x, y -> if (y in 120..125 && x in 30..169 && x % 4 != 0) 20 else null }
        val r = CleanLogic.inkRatio(px, 200, 260)
        assertTrue(r > Sensitivity.HIGH.maxInk)
        assertFalse(CleanLogic.isBlank(r, 0, Sensitivity.HIGH))
        assertFalse(CleanLogic.isBlank(0.0, 12, Sensitivity.HIGH))
        assertFalse(CleanLogic.isBlank(0.004, 0, Sensitivity.LOW))
        assertTrue(CleanLogic.isBlank(0.004, 0, Sensitivity.HIGH))
    }

    @Test fun `duplicates by text, else by picture`() {
        val long = "Contrato de prestação de serviços cláusula primeira"
        val groups = CleanLogic.duplicateGroups(listOf(
            long to 1L, "outra página com bastante texto diferente" to 1L, long.uppercase() to 999L,
            "" to 0b1111L, "" to 0b1110L, "" to 0xFFFF_FFFFL,
        ))
        assertEquals(listOf(listOf(0, 2), listOf(3, 4)), groups)
        assertEquals(emptyList<List<Int>>(), CleanLogic.duplicateGroups(listOf("" to 5L, "x".repeat(30) to 5L)))
    }

    @Test fun `hash of a 9x8 thumbnail`() {
        val a = IntArray(72) { (it % 9) * 20 }
        val b = a.copyOf().also { it[0] = 250 }
        assertEquals(0, java.lang.Long.bitCount(CleanLogic.dHash(a) xor CleanLogic.dHash(a)))
        assertTrue(java.lang.Long.bitCount(CleanLogic.dHash(a) xor CleanLogic.dHash(b)) <= 2)
    }

    @Test fun `split by size`() {
        assertEquals(CleanLogic.SizePlan(listOf(listOf(0, 1), listOf(2, 3), listOf(4)), emptyList()), CleanLogic.planBySize(listOf<Int>(4, 4, 4, 4, 4), 10))
        assertEquals(CleanLogic.SizePlan(listOf(listOf(0), listOf(1), listOf(2, 3)), listOf(1)), CleanLogic.planBySize(listOf<Long>(3, 15, 3, 3), 10L))
    }

    @Test fun `bookmark ranges and names`() {
        val marks = listOf(Mark("Capítulo 1", 1, 2), Mark("1.1", 2, 3), Mark("1.2", 2, 5), Mark("Capítulo 2", 1, 7), Mark("Capítulo 2", 1, 7), Mark("Anexo: A/B?", 1, 9))
        assertEquals(listOf(Chapter(null, 0, 1), Chapter("Capítulo 1", 2, 6), Chapter("Capítulo 2", 7, 8), Chapter("Anexo: A/B?", 9, 11)), CleanLogic.chapterRanges(marks, 1, 12))
        assertEquals(listOf(0 to 1, 2 to 2, 3 to 4, 5 to 6, 7 to 8, 9 to 11), CleanLogic.chapterRanges(marks, 2, 12).map { it.start to it.end })
        assertEquals(emptyList<Chapter>(), CleanLogic.chapterRanges(emptyList(), 1, 5))
        assertEquals(listOf("00 - livro.pdf", "01 - Anexo A B.pdf", "02 - Cap.pdf", "03 - Cap (2).pdf"), CleanLogic.fileNames(listOf(null, "Anexo: A/B?", "Cap", "Cap"), "livro"))
    }
}
