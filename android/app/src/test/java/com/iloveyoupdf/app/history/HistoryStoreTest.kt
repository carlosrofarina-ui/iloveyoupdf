package com.iloveyoupdf.app.history

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class HistoryStoreTest {
    private val context get() = ApplicationProvider.getApplicationContext<Context>()
    private lateinit var store: HistoryStore

    @Before fun setUp() { HistoryStore.reset(); store = HistoryStore.get(context) }
    @After fun tearDown() = HistoryStore.reset()

    @Test fun foldRemovesAccentsAndCase() {
        assertEquals("contratacao de aluguel 2026", HistoryStore.fold("Contratação de ALUGUEL — 2026!"))
        assertEquals("contr* alug*", HistoryStore.ftsQuery("  Contr  alúg "))
        assertNull(HistoryStore.ftsQuery("  -- "))
    }

    @Test fun recordIsIdempotentPerUriAndKeepsUserData() {
        val id = store.record("file:///a.pdf", "a.pdf", now = 1)
        store.setFavorite(id, true); store.move(id, "Contas")
        val again = store.record("file:///a.pdf", "a.pdf", HistoryItem.SOURCE_GENERATED, sizeBytes = 99, now = 5)
        assertEquals(id, again)
        val item = store.get(id)!!
        assertTrue(item.favorite); assertEquals("Contas", item.folder)
        assertEquals(5L, item.openedAt); assertEquals(99L, item.sizeBytes)
        assertEquals(HistoryItem.SOURCE_GENERATED, item.source)
        assertEquals(1, store.list().size)
    }

    @Test fun searchesByNameAndByTextIgnoringAccents() {
        val a = store.record("file:///x/recibo.pdf", "recibo-mercado.pdf", now = 1)
        val b = store.record("file:///x/scan.pdf", "iloveyoupdf.org-2026.pdf", now = 2)
        store.setText(b, "Contrato de locação residencial\nAluguel mensal R$ 1.500")
        assertEquals(listOf(a), store.list("mercado").map { it.id })
        assertEquals(listOf(b), store.list("locacao").map { it.id })
        assertEquals(listOf(b), store.list("contr alug").map { it.id }) // prefixes, every word
        assertTrue(store.list("inexistente").isEmpty())
        assertTrue(store.get(b)!!.hasText)
        assertEquals(listOf(a), store.unindexed().map { it.id })
    }

    @Test fun renameUpdatesTheSearchIndex() {
        val id = store.record("file:///r.pdf", "velho.pdf")
        store.rename(id, "Nota fiscal março.pdf")
        assertEquals("Nota fiscal março.pdf", store.get(id)!!.name)
        assertEquals(1, store.list("marco").size)
        assertTrue(store.list("velho").isEmpty())
        store.rename(id, "   ") // blank is ignored
        assertEquals("Nota fiscal março.pdf", store.get(id)!!.name)
    }

    @Test fun foldersFavoritesAndFilters() {
        val a = store.record("u:a", "a.pdf", now = 1)
        val b = store.record("u:b", "b.pdf", now = 2)
        store.record("u:c", "c.pdf", now = 3)
        store.createFolder("Vazia")
        store.move(a, "Trabalho"); store.move(b, "Trabalho")
        store.setFavorite(b, true)
        assertEquals(listOf("Trabalho", "Vazia"), store.folders())
        assertEquals(listOf(b, a), store.list(folder = "Trabalho").map { it.id })
        assertEquals(listOf(b), store.list(favoritesOnly = true).map { it.id })
        assertEquals(listOf("a.pdf", "b.pdf", "c.pdf"), store.list(sort = HistorySort.NAME).map { it.name })
        assertEquals(b, store.list(sort = HistorySort.FAVORITES_FIRST).first().id)
        store.deleteFolder("Trabalho")
        assertEquals("", store.get(a)!!.folder)
        assertEquals(listOf("Vazia"), store.folders())
    }

    @Test fun deleteRemovesEntryAndIndexAndOwnFile() {
        val f = File(context.filesDir, "scans/doc.pdf").apply { parentFile!!.mkdirs(); writeText("%PDF-1.4") }
        File(f.parentFile, "doc.txt").writeText("segredo")
        val id = store.record(Uri.fromFile(f).toString(), "doc.pdf", HistoryItem.SOURCE_GENERATED)
        HistoryRepository.index(context, id)
        assertEquals(1, store.list("segredo").size) // the scanner's OCR sidecar is indexed
        assertTrue(HistoryRepository.delete(context, store.get(id)!!, alsoFile = true))
        assertFalse(f.exists())
        assertNull(store.get(id))
        assertTrue(store.list("segredo").isEmpty())
    }

    @Test fun indexesThePdfTextLayer() {
        val f = File(context.cacheDir, "t.pdf")
        com.tom_roush.pdfbox.android.PDFBoxResourceLoader.init(context)
        com.tom_roush.pdfbox.pdmodel.PDDocument().use { doc ->
            val page = com.tom_roush.pdfbox.pdmodel.PDPage(); doc.addPage(page)
            com.tom_roush.pdfbox.pdmodel.PDPageContentStream(doc, page).use { cs ->
                cs.beginText(); cs.setFont(com.tom_roush.pdfbox.pdmodel.font.PDType1Font.HELVETICA, 12f)
                cs.newLineAtOffset(50f, 700f); cs.showText("Relatorio trimestral"); cs.endText()
            }
            doc.save(f)
        }
        val id = store.record(Uri.fromFile(f).toString(), "t.pdf")
        HistoryRepository.index(context, id)
        assertEquals(listOf(id), store.list("trimestral").map { it.id })
    }
}
