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

    @Test fun tagsCreateRenameColorFilterAndDelete() {
        val a = store.record("u:a", "nf-janeiro.pdf", now = 1)
        val b = store.record("u:b", "contrato.pdf", now = 2)
        val nf = store.createTag("Notas fiscais", 0xFFD6243AL)
        val ct = store.createTag("Contratos", 0xFF1E7A4FL)
        assertEquals(nf, store.createTag("  notas FISCAIS ", 1L)) // same name, case ignored: reused
        assertEquals(listOf("Contratos", "Notas fiscais"), store.tags().map { it.name })
        store.bulk(listOf(a, b)) { setTagged(it, nf, true) }
        store.setTagged(b, ct, true)
        store.setTagged(b, ct, true) // idempotent
        assertEquals(setOf(nf, ct), store.get(b)!!.tagIds.toSet())
        assertEquals(listOf(b, a), store.list(tagId = nf).map { it.id })
        assertEquals(listOf(b), store.list(tagId = ct).map { it.id })
        assertEquals(listOf(nf), store.list().first { it.id == a }.tagIds)
        store.renameTag(ct, "Contratos 2026"); store.setTagColor(ct, 0xFF2F5FC4L)
        assertEquals(HistoryTag(ct, "Contratos 2026", 0xFF2F5FC4L), store.tags().first { it.id == ct })
        store.renameTag(ct, "notas fiscais") // would clash: ignored
        assertEquals("Contratos 2026", store.tags().first { it.id == ct }.name)
        store.setTagged(a, nf, false)
        assertEquals(listOf(b), store.list(tagId = nf).map { it.id })
        store.deleteTag(nf)
        assertEquals(listOf(ct), store.get(b)!!.tagIds)
        store.delete(b)
        assertTrue(store.list(tagId = ct).isEmpty())
    }

    @Test fun moreSortsAndBulkMove() {
        val a = store.record("u:a", "a.pdf", sizeBytes = 10, now = 1)
        val b = store.record("u:b", "b.pdf", sizeBytes = 30, now = 2)
        val c = store.record("u:c", "c.pdf", sizeBytes = 20, now = 3)
        assertEquals(listOf(a, b, c), store.list(sort = HistorySort.OLDEST).map { it.id })
        assertEquals(listOf(b, c, a), store.list(sort = HistorySort.SIZE).map { it.id })
        store.bulk(setOf(a, c)) { move(it, "Casa") }
        assertEquals(listOf(c, a), store.list(folder = "Casa").map { it.id })
    }

    @Test fun filesWithoutTextNeedOcrAndLeaveTheQueue() {
        val f = File(context.cacheDir, "foto.pdf").apply { writeText("not really a pdf") }
        val id = store.record(Uri.fromFile(f).toString(), "foto.pdf")
        assertFalse(store.get(id)!!.needsOcr)
        assertEquals(listOf(id), store.unindexed().map { it.id })
        HistoryRepository.index(context, id) // no text layer
        assertTrue(store.get(id)!!.needsOcr)
        assertTrue(store.unindexed().isEmpty()) // incremental: not retried by the background indexer
        store.setText(id, "texto do OCR")       // what "indexar com OCR" stores
        assertFalse(store.get(id)!!.needsOcr)
        assertEquals(listOf(id), store.list("ocr").map { it.id })
    }

    @Test fun upgradesVersion1Databases() {
        HistoryStore.reset()
        context.deleteDatabase("ilyp_history.db")
        context.openOrCreateDatabase("ilyp_history.db", Context.MODE_PRIVATE, null).use { db ->
            db.execSQL("CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, uri TEXT NOT NULL UNIQUE, name TEXT NOT NULL, folder TEXT NOT NULL DEFAULT '', favorite INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, opened_at INTEGER NOT NULL, size INTEGER NOT NULL DEFAULT -1, mime TEXT, source TEXT NOT NULL, has_text INTEGER NOT NULL DEFAULT 0)")
            db.execSQL("CREATE TABLE folders (name TEXT PRIMARY KEY)")
            db.execSQL("CREATE VIRTUAL TABLE items_fts USING fts4(name, body)")
            db.execSQL("INSERT INTO items(id, uri, name, created_at, opened_at, source, has_text) VALUES (1, 'u:old', 'antigo.pdf', 5, 5, 'opened', 1)")
            db.execSQL("INSERT INTO items_fts(docid, name, body) VALUES (1, 'antigo pdf', 'relatorio')")
            db.version = 1
        }
        store = HistoryStore.get(context)
        val old = store.get(1)!!
        assertEquals("antigo.pdf", old.name)
        assertEquals(5L, old.indexedAt)
        assertEquals(1, store.list("relatorio").size)
        val t = store.createTag("Antigos", 1L)
        store.setTagged(1, t, true)
        assertEquals(listOf(1L), store.list(tagId = t).map { it.id })
    }
}
