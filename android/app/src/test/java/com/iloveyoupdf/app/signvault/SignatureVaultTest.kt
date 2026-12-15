package com.iloveyoupdf.app.signvault

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SignatureVaultTest {
    /** Stores bytes XOR-ed, like a cipher would, so the test can check nothing is kept in clear. */
    private class FakeBlobs : SecretBlobs {
        val stored = HashMap<String, ByteArray>()
        private fun x(b: ByteArray) = ByteArray(b.size) { (b[it].toInt() xor 0x5A).toByte() }
        override fun read(name: String) = stored[name]?.let(::x)
        override fun write(name: String, bytes: ByteArray) { stored[name] = x(bytes) }
        override fun delete(name: String) { stored.remove(name) }
    }

    private var now = 1_000L
    private var n = 0
    private fun vault(blobs: SecretBlobs = FakeBlobs()) = SignatureVault(blobs, clock = { now++ }, newId = { "id-${++n}" })
    private val png = byteArrayOf(1, 2, 3, 4)

    @Test fun savesAndReadsBackNewestFirst() {
        val v = vault()
        v.save("Carlos", png)
        v.save("Rubrica", byteArrayOf(9))
        assertEquals(listOf("Rubrica", "Carlos"), v.list().map { it.name })
        assertArrayEquals(png, v.image(v.list().last().id))
    }

    @Test fun keepsAtMostThree() {
        val v = vault()
        repeat(3) { v.save("s$it", png) }
        assertTrue(v.isFull)
        try { v.save("quarta", png); throw AssertionError("expected VaultFullException") } catch (_: VaultFullException) {}
        assertEquals(3, v.list().size)
    }

    @Test fun renameAndDelete() {
        val v = vault()
        val a = v.save("A", png)
        val b = v.save("B", png)
        assertEquals("Nova", v.rename(a.id, "  Nova  ")!!.name)
        assertEquals("B", v.rename(b.id, "   ")!!.name) // blank keeps the old name
        assertNull(v.rename("nope", "x"))
        v.delete(a.id)
        assertEquals(listOf(b.id), v.list().map { it.id })
        assertNull(v.image(a.id))
        assertFalse(v.isFull)
    }

    @Test fun deletingFreesASlot() {
        val v = vault()
        val first = v.save("1", png); v.save("2", png); v.save("3", png)
        v.delete(first.id)
        v.save("4", png)
        assertEquals(3, v.list().size)
    }

    @Test fun nothingInClear() {
        val blobs = FakeBlobs()
        val v = vault(blobs)
        v.save("Carlos Segredo", png)
        val raw = blobs.stored.values.joinToString { it.decodeToString() }
        assertFalse(raw.contains("Carlos Segredo"))
        assertFalse(blobs.stored.values.any { it.contentEquals(png) })
    }

    @Test fun corruptIndexReadsAsEmpty() {
        val blobs = FakeBlobs()
        blobs.write(SignatureVault.INDEX, "{not json".encodeToByteArray())
        assertEquals(emptyList<VaultEntry>(), vault(blobs).list())
    }

    @Test fun namesAreCleaned() {
        assertEquals("Ana Maria", SignatureVault.cleanName(" Ana\n  Maria\u0007 "))
        assertEquals("Assinatura", SignatureVault.cleanName("   "))
        assertEquals(SignatureVault.MAX_NAME, SignatureVault.cleanName("x".repeat(100)).length)
    }

    @Test fun unsafeIdsNeverReachTheStore() {
        assertNull(vault().image("../../etc/passwd"))
        assertFalse(SignatureVault.isId("a/b"))
        assertTrue(SignatureVault.isId("3f2a-77"))
    }
}
