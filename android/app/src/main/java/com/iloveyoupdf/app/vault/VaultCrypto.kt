package com.iloveyoupdf.app.vault

import android.content.Context
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.StreamingAead
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import com.google.crypto.tink.streamingaead.StreamingAeadConfig
import java.io.File
import java.io.InputStream
import java.io.OutputStream

/**
 * Encryption at rest for the vault: Tink streaming AEAD (AES-256-GCM-HKDF, 4 KB segments), so
 * big PDFs never sit whole in memory. The keyset is itself encrypted by a master key that lives in
 * the Android Keystore and never leaves it; clearing the app's data or uninstalling destroys it,
 * and with it every vault file. There is no copy anywhere else: no server, no backup.
 *
 * Each file is bound to its slot id (associated data), so ciphertexts can't be swapped between slots.
 */
class VaultCrypto(private val aead: StreamingAead) {

    fun encrypt(input: InputStream, target: File, slot: String) {
        target.parentFile?.mkdirs()
        val tmp = File(target.parentFile, target.name + ".part")
        tmp.outputStream().use { raw ->
            aead.newEncryptingStream(raw, slot.toByteArray()).use { enc -> input.copyTo(enc) }
        }
        if (!tmp.renameTo(target)) { tmp.delete(); error("could not write ${target.name}") }
    }

    fun decrypt(source: File, output: OutputStream, slot: String) {
        source.inputStream().use { raw ->
            aead.newDecryptingStream(raw, slot.toByteArray()).use { dec -> dec.copyTo(output) }
        }
    }

    companion object {
        const val TEMPLATE = "AES256_GCM_HKDF_4KB"
        private const val KEYSET_PREFS = "ilyp_vault_keyset"
        private const val KEYSET_NAME = "vault_keyset"
        private const val MASTER_KEY_URI = "android-keystore://ilyp_vault_master_key"

        @Volatile private var instance: VaultCrypto? = null

        /** The device's vault crypto (keyset wrapped by the Keystore master key). */
        fun get(context: Context): VaultCrypto = instance ?: synchronized(this) {
            instance ?: run {
                StreamingAeadConfig.register()
                val handle = AndroidKeysetManager.Builder()
                    .withSharedPref(context.applicationContext, KEYSET_NAME, KEYSET_PREFS)
                    .withKeyTemplate(KeyTemplates.get(TEMPLATE))
                    .withMasterKeyUri(MASTER_KEY_URI)
                    .build()
                    .keysetHandle
                @Suppress("DEPRECATION")
                VaultCrypto(handle.getPrimitive(StreamingAead::class.java)).also { instance = it }
            }
        }

        /** For tests (no Keystore under Robolectric): use this crypto instead. */
        internal fun override(crypto: VaultCrypto?) { instance = crypto }
    }
}
