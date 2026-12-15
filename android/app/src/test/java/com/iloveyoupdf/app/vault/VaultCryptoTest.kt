package com.iloveyoupdf.app.vault

import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.KeysetHandle
import com.google.crypto.tink.StreamingAead
import com.google.crypto.tink.streamingaead.StreamingAeadConfig
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.random.Random

/** Encryption round trip with a real Tink keyset (the Keystore wrapping isn't available on the JVM). */
class VaultCryptoTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun crypto(): VaultCrypto {
        StreamingAeadConfig.register()
        @Suppress("DEPRECATION")
        return VaultCrypto(KeysetHandle.generateNew(KeyTemplates.get(VaultCrypto.TEMPLATE)).getPrimitive(StreamingAead::class.java))
    }

    private fun containsSlice(hay: ByteArray, needle: ByteArray): Boolean {
        outer@ for (i in 0..hay.size - needle.size) {
            for (j in needle.indices) if (hay[i + j] != needle[j]) continue@outer
            return true
        }
        return false
    }

    @Test fun roundTripSmallAndLarge() {
        val c = crypto()
        for (size in listOf(0, 1, 4096, 4097, 300_000)) {
            val plain = Random(size).nextBytes(size)
            val f = File(tmp.root, "f$size.bin")
            c.encrypt(plain.inputStream(), f, "slot-$size")
            val out = ByteArrayOutputStream()
            c.decrypt(f, out, "slot-$size")
            assertArrayEquals("size $size", plain, out.toByteArray())
        }
    }

    @Test fun ciphertextDoesNotContainPlaintext() {
        val c = crypto()
        val plain = "%PDF-1.7 Contrato de aluguel CPF 123.456.789-00 ".repeat(200).toByteArray()
        val f = File(tmp.root, "a.bin")
        c.encrypt(plain.inputStream(), f, "a")
        val bytes = f.readBytes()
        assertFalse(containsSlice(bytes, "Contrato de aluguel".toByteArray()))
        assertFalse(containsSlice(bytes, "%PDF".toByteArray()))
        assertFalse(File(tmp.root, "a.bin.part").exists())
    }

    @Test fun wrongSlotOrOtherKeyFails() {
        val c = crypto()
        val f = File(tmp.root, "b.bin")
        c.encrypt("segredo".byteInputStream(), f, "slot-b")
        assertTrue(runCatching { c.decrypt(f, ByteArrayOutputStream(), "slot-other") }.isFailure)
        assertTrue(runCatching { crypto().decrypt(f, ByteArrayOutputStream(), "slot-b") }.isFailure)
    }

    @Test fun tamperingIsDetected() {
        val c = crypto()
        val f = File(tmp.root, "c.bin")
        c.encrypt(Random(1).nextBytes(10_000).inputStream(), f, "c")
        val bytes = f.readBytes(); bytes[bytes.size / 2] = (bytes[bytes.size / 2].toInt() xor 1).toByte(); f.writeBytes(bytes)
        assertTrue(runCatching { c.decrypt(f, ByteArrayOutputStream(), "c") }.isFailure)
    }
}
