package com.iloveyoupdf.app.vault

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import com.chethan616.clearpdf.data.repository.RecentFile
import com.chethan616.clearpdf.data.repository.RecentFilesManager
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.KeysetHandle
import com.google.crypto.tink.StreamingAead
import com.google.crypto.tink.streamingaead.StreamingAeadConfig
import com.iloveyoupdf.app.history.HistoryRepository
import com.iloveyoupdf.app.history.HistoryStore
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
import java.io.ByteArrayOutputStream
import java.io.File

/** What must stay out of history, search and recents, and moving files into the vault. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class VaultRulesTest {
    private val context get() = ApplicationProvider.getApplicationContext<Context>()

    @Before fun setUp() {
        HistoryStore.reset(); VaultStore.reset()
        StreamingAeadConfig.register()
        @Suppress("DEPRECATION")
        VaultCrypto.override(VaultCrypto(KeysetHandle.generateNew(KeyTemplates.get(VaultCrypto.TEMPLATE)).getPrimitive(StreamingAead::class.java)))
    }

    @After fun tearDown() {
        VaultSession.lock(context); VaultCrypto.override(null); HistoryStore.reset(); VaultStore.reset()
    }

    @Test fun pureRules() {
        val v = "/data/user/0/app/files/vault"; val o = "/data/user/0/app/cache/vault_open"
        assertTrue(VaultRules.isVaultUri("file://$v/abc.bin", v, o))
        assertTrue(VaultRules.isVaultUri("file://$o/abc-doc.pdf", v, o))
        assertTrue(VaultRules.isVaultUri("$v/x.bin", v, o))
        assertTrue(VaultRules.isVaultUri("file:///data/user/0/app/files/scans/../vault/x.bin", v, o))
        assertTrue(VaultRules.isVaultUri("content://com.iloveyoupdf.app.provider/scan_images/vault_open/x.pdf", v, o))
        assertFalse(VaultRules.isVaultUri("file:///data/user/0/app/files/vaultish/x.pdf", v, o))
        assertFalse(VaultRules.isVaultUri("file:///data/user/0/app/files/scans/x.pdf", v, o))
        assertFalse(VaultRules.isVaultUri("content://com.android.providers.downloads/document/12", v, o))
        assertFalse(VaultRules.isVaultUri("https://example.org/vault/x.pdf", v, o))
    }

    @Test fun vaultFilesNeverReachRecentsOrHistory() {
        val f = File(VaultRules.openDir(context).apply { mkdirs() }, "s-doc.pdf").apply { writeText("x") }
        RecentFilesManager.addRecent(context, RecentFile(name = "doc.pdf", uriString = Uri.fromFile(f).toString(), timestamp = 1))
        assertTrue(RecentFilesManager.getRecents(context).none { it.uriString.contains("vault") })
        HistoryRepository.record(context, Uri.fromFile(f), "doc.pdf", generated = true)
        Thread.sleep(300)
        assertTrue(HistoryStore.get(context).list().isEmpty())
    }

    @Test fun moveToVaultEncryptsAndRemovesFromHistoryAndSearch() {
        val src = File(context.filesDir, "scans/contrato.pdf").apply { parentFile!!.mkdirs(); writeText("conteudo secreto") }
        val store = HistoryStore.get(context)
        val id = store.record(Uri.fromFile(src).toString(), "contrato.pdf", sizeBytes = src.length())
        store.setText(id, "contrato de aluguel secreto")
        assertEquals(1, store.list("secreto").size)

        HistoryRepository.moveToVault(context, store.get(id)!!, deleteOriginal = true)

        assertNull(store.get(id))
        assertTrue(store.list("secreto").isEmpty())
        assertTrue(store.list("contrato").isEmpty())
        assertFalse(src.exists())
        val vault = VaultStore.get(context)
        val item = vault.list().single()
        assertEquals("contrato.pdf", item.name)
        val enc = File(VaultRules.vaultDir(context), item.slot + ".bin")
        assertTrue(enc.isFile)
        assertFalse(String(enc.readBytes(), Charsets.ISO_8859_1).contains("secreto"))

        // locked: no decrypted copy
        assertTrue(runCatching { vault.openCopy(item) }.isFailure)
        VaultSession.unlock()
        val copy = vault.openCopy(item)
        assertEquals("conteudo secreto", copy.readText())
        assertTrue(VaultRules.isVaultUri(context, Uri.fromFile(copy)))
        // locking wipes the decrypted copies
        VaultSession.lock(context)
        assertFalse(copy.exists())
        val out = ByteArrayOutputStream()
        VaultCrypto.get(context).decrypt(enc, out, item.slot)
        assertEquals("conteudo secreto", out.toString())
    }

    @Test fun keepOriginalWhenAsked() {
        val src = File(context.filesDir, "scans/b.pdf").apply { parentFile!!.mkdirs(); writeText("b") }
        val store = HistoryStore.get(context)
        val id = store.record(Uri.fromFile(src).toString(), "b.pdf")
        HistoryRepository.moveToVault(context, store.get(id)!!, deleteOriginal = false)
        assertTrue(src.exists())
        assertNull(store.get(id))
        assertEquals(1, VaultStore.get(context).list().size)
    }

    @Test fun eraseAllRemovesEverything() {
        val vault = VaultStore.get(context)
        vault.add("a".byteInputStream(), "a.pdf", "application/pdf", 1)
        vault.add("b".byteInputStream(), "b.pdf", "application/pdf", 1)
        vault.eraseAll()
        assertTrue(vault.list().isEmpty())
        assertFalse(VaultRules.vaultDir(context).exists())
    }
}
