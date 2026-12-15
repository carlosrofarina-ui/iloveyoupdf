package com.iloveyoupdf.app.signvault

import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.util.UUID

/** Where the vault keeps its bytes. The app's implementation encrypts ([KeystoreBlobs]). */
interface SecretBlobs {
    fun read(name: String): ByteArray?
    fun write(name: String, bytes: ByteArray)
    fun delete(name: String)
}

/** One saved signature or initials (rubrica); the image is a transparent PNG kept apart. */
@Serializable
data class VaultEntry(val id: String, val name: String, val createdAt: Long)

class VaultFullException : IllegalStateException("signature vault is full")

/**
 * Up to [MAX] saved signatures / initials, on the device only. The index (names) and every image
 * go through [SecretBlobs], so with [KeystoreBlobs] nothing is stored in clear. Newest first.
 */
class SignatureVault(
    private val blobs: SecretBlobs,
    private val clock: () -> Long = System::currentTimeMillis,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val serializer = ListSerializer(VaultEntry.serializer())

    @Synchronized
    fun list(): List<VaultEntry> = runCatching {
        blobs.read(INDEX)?.let { json.decodeFromString(serializer, it.decodeToString()) }
    }.getOrNull().orEmpty().sortedByDescending { it.createdAt }

    val isFull: Boolean get() = list().size >= MAX

    fun image(id: String): ByteArray? = if (isId(id)) blobs.read(imageName(id)) else null

    /** Saves [png] under [name]; throws [VaultFullException] when [MAX] are already saved. */
    @Synchronized
    fun save(name: String, png: ByteArray, fallbackName: String = DEFAULT_NAME): VaultEntry {
        val current = list()
        if (current.size >= MAX) throw VaultFullException()
        require(png.isNotEmpty()) { "empty image" }
        val entry = VaultEntry(newId(), cleanName(name, fallbackName), clock())
        blobs.write(imageName(entry.id), png)
        writeIndex(listOf(entry) + current)
        return entry
    }

    @Synchronized
    fun rename(id: String, name: String): VaultEntry? {
        val current = list()
        val old = current.firstOrNull { it.id == id } ?: return null
        val renamed = old.copy(name = cleanName(name, old.name))
        writeIndex(current.map { if (it.id == id) renamed else it })
        return renamed
    }

    @Synchronized
    fun delete(id: String) {
        val current = list()
        if (current.none { it.id == id }) return
        writeIndex(current.filterNot { it.id == id })
        if (isId(id)) blobs.delete(imageName(id))
    }

    private fun writeIndex(entries: List<VaultEntry>) =
        blobs.write(INDEX, json.encodeToString(serializer, entries).encodeToByteArray())

    companion object {
        const val MAX = 3
        const val MAX_NAME = 40
        const val DEFAULT_NAME = "Assinatura"
        internal const val INDEX = "index.json"
        internal fun imageName(id: String) = "sig-$id.png"
        /** Ids become file names: only letters, digits and '-'. */
        internal fun isId(id: String) = id.isNotEmpty() && id.length <= 64 && id.all { it.isLetterOrDigit() || it == '-' }

        /** Trimmed, control characters removed, at most [MAX_NAME] characters; [fallback] when blank. */
        fun cleanName(name: String, fallback: String = DEFAULT_NAME): String =
            name.filterNot { it.isISOControl() }.trim().replace(Regex("\\s+"), " ").take(MAX_NAME).trim().ifBlank { fallback }
    }
}
