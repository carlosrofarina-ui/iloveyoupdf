package com.iloveyoupdf.app.signvault

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.security.crypto.EncryptedFile
import androidx.security.crypto.MasterKey
import com.chethan616.clearpdf.data.repository.SignatureManager
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * [SecretBlobs] encrypted with Jetpack Security: AES-256-GCM (streaming, 4 KB segments) under a
 * master key that lives in the Android Keystore, so the files in `filesDir/signature_vault` are
 * unreadable outside the app (and without the device's key). EncryptedFile can't overwrite, so a
 * write deletes first; the file name is bound to its content, so files are never renamed.
 */
@Suppress("DEPRECATION") // security-crypto 1.1 is deprecated but still the Jetpack API asked for
class KeystoreBlobs(context: Context) : SecretBlobs {
    private val app = context.applicationContext
    private val dir = File(app.filesDir, "signature_vault").apply { mkdirs() }
    private val masterKey by lazy {
        MasterKey.Builder(app).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
    }

    private fun file(name: String): File {
        require(name.isNotEmpty() && name.all { it.isLetterOrDigit() || it in "-._" }) { "bad name" }
        return File(dir, name)
    }

    private fun encrypted(f: File) =
        EncryptedFile.Builder(app, f, masterKey, EncryptedFile.FileEncryptionScheme.AES256_GCM_HKDF_4KB).build()

    override fun read(name: String): ByteArray? {
        val f = file(name)
        if (!f.isFile) return null
        return runCatching { encrypted(f).openFileInput().use { it.readBytes() } }.getOrNull()
    }

    override fun write(name: String, bytes: ByteArray) {
        val f = file(name)
        f.delete()
        encrypted(f).openFileOutput().use { it.write(bytes) }
    }

    override fun delete(name: String) {
        file(name).delete()
    }
}

/** The app's one vault, plus PNG ↔ Bitmap helpers and the move of the old clear-text signatures. */
object SignatureVaults {
    @Volatile private var vault: SignatureVault? = null

    fun get(context: Context): SignatureVault =
        vault ?: synchronized(this) { vault ?: SignatureVault(KeystoreBlobs(context)).also { vault = it } }

    fun png(bitmap: Bitmap): ByteArray =
        ByteArrayOutputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it); it.toByteArray() }

    fun bitmap(png: ByteArray): Bitmap? =
        BitmapFactory.decodeByteArray(png, 0, png.size, BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.ARGB_8888 })
            ?.let { if (it.isMutable) it else it.copy(Bitmap.Config.ARGB_8888, true) }

    /**
     * Signatures saved by earlier versions as plain PNGs (filesDir/signatures) move into the vault
     * while there is room; each moved file is deleted. Extras stay where they were.
     */
    fun migrateLegacy(context: Context, vault: SignatureVault = get(context)) {
        val legacy = runCatching { SignatureManager.listSignatures(context) }.getOrDefault(emptyList())
        for (f in legacy.reversed()) { // oldest first, so the newest ends up first
            if (vault.isFull) break
            val bytes = runCatching { f.readBytes() }.getOrNull() ?: continue
            if (bitmap(bytes) == null) continue
            vault.save(SignatureManager.displayName(f), bytes)
            f.delete()
        }
    }
}
