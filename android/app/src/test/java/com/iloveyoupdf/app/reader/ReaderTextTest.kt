package com.iloveyoupdf.app.reader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReaderTextTest {
    private fun line(text: String, top: Float, h: Float = 0.02f, right: Float = 0.9f, bold: Boolean = false) =
        ReflowLine(text, 0.1f, top, right, top + h, bold)

    @Test fun reflowDetectsHeadingAndParagraphs() {
        val lines = listOf(
            line("Capítulo 1", 0.05f, h = 0.04f),
            line("Era uma vez um leitor que gos-", 0.12f),
            line("tava de PDFs e lia todos os dias", 0.143f),
            line("até tarde.", 0.166f, right = 0.4f),
            line("Outro parágrafo começa aqui.", 0.22f),
        )
        val blocks = Reflow.page(3, lines)
        assertEquals(3, blocks.size)
        assertEquals(BlockKind.HEADING, blocks[0].kind)
        assertEquals("Capítulo 1", blocks[0].text)
        assertEquals("Era uma vez um leitor que gostava de PDFs e lia todos os dias até tarde.", blocks[1].text)
        assertEquals(BlockKind.PARAGRAPH, blocks[1].kind)
        assertEquals("Outro parágrafo começa aqui.", blocks[2].text)
        assertTrue(blocks.all { it.page == 3 })
    }

    @Test fun reflowSortsByPositionAndSkipsBlank() {
        val blocks = Reflow.page(0, listOf(line("segunda", 0.5f), line("  ", 0.3f), line("primeira", 0.1f)))
        assertEquals(2, blocks.size)
        assertEquals("primeira", blocks[0].text)
    }

    @Test fun shortBoldLineIsHeading() {
        val blocks = Reflow.page(0, listOf(line("Resumo", 0.1f, bold = true), line("Texto normal do corpo.", 0.125f)))
        assertEquals(BlockKind.HEADING, blocks[0].kind)
        assertEquals(BlockKind.PARAGRAPH, blocks[1].kind)
    }

    @Test fun reflowEmpty() = assertTrue(Reflow.page(0, emptyList()).isEmpty())

    @Test fun sentencesSplitKeepingAbbreviations() {
        val t = "O Dr. Silva chegou. Ele leu o art. 5 da lei! Depois? Foi embora…  Fim"
        val s = Sentences.split(t).map { t.substring(it.first, it.last + 1) }
        assertEquals(listOf("O Dr. Silva chegou.", "Ele leu o art. 5 da lei!", "Depois?", "Foi embora…", "Fim"), s)
    }

    @Test fun sentencesOfBlankText() = assertTrue(Sentences.split("   ").isEmpty())

    @Test fun languageGuess() {
        assertEquals("pt", LanguageGuess.guess("O contrato não foi assinado pelas partes e também não tem data."))
        assertEquals("es", LanguageGuess.guess("El contrato no fue firmado por las partes y también es muy largo."))
        assertEquals("en", LanguageGuess.guess("The contract was not signed by the parties and it has no date."))
        assertNull(LanguageGuess.guess("12345 ---"))
    }

    @Test fun utterancesFollowBlocks() {
        val blocks = listOf(
            ReflowBlock(0, BlockKind.HEADING, "Título"),
            ReflowBlock(1, BlockKind.PARAGRAPH, "Uma frase. Outra frase."),
        )
        val u = buildUtterances(blocks)
        assertEquals(listOf("Título", "Uma frase.", "Outra frase."), u.map { it.text })
        assertEquals(1, u[2].block)
        assertEquals(1, u[2].page)
        assertEquals(11, u[2].start)
        assertEquals(1, firstUtteranceOnPage(u, 1))
        assertEquals(0, firstUtteranceOnPage(u, 0))
        assertEquals(2, firstUtteranceOnPage(u, 9))
    }

    @Test fun speechRateSteps() {
        assertEquals(1.25f, SpeechRates.next(1f))
        assertEquals(0.75f, SpeechRates.next(2f))
    }
}
