package com.iloveyoupdf.app.vault

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.net.Uri
import java.io.File
import java.io.InputStream
import java.util.UUID

/** One file in the vault; its bytes are `files/vault/<slot>.bin`, encrypted. */
data class VaultItem(val slot: String, val name: String, val mime: String?, val sizeBytes: Long, val addedAt: Long)

/**
 * The vault's own catalogue, in a database separate from the history: no full-text index, nothing
 * searchable from outside, nothing a widget or shortcut reads. File names are the only metadata.
 */
class VaultStore internal constructor(
    private val context: Context,
    private val crypto: () -> VaultCrypto = { VaultCrypto.get(context) },
) : SQLiteOpenHelper(context.applicationContext, DB_NAME, null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE vault (slot TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT, size INTEGER NOT NULL, added_at INTEGER NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    private fun fileOf(slot: String) = File(VaultRules.vaultDir(context), "$slot.bin")

    /** Encrypts [input] into a new slot. */
    fun add(input: InputStream, name: String, mime: String?, sizeBytes: Long, now: Long = System.currentTimeMillis()): VaultItem {
        val slot = UUID.randomUUID().toString()
        crypto().encrypt(input, fileOf(slot), slot)
        val item = VaultItem(slot, name, mime, sizeBytes, now)
        writableDatabase.insertOrThrow("vault", null, ContentValues().apply {
            put("slot", slot); put("name", name); put("mime", mime); put("size", sizeBytes); put("added_at", now)
        })
        return item
    }

    fun list(): List<VaultItem> =
        readableDatabase.rawQuery("SELECT slot, name, mime, size, added_at FROM vault ORDER BY added_at DESC", null).use { c ->
            buildList { while (c.moveToNext()) add(VaultItem(c.getString(0), c.getString(1), c.getString(2), c.getLong(3), c.getLong(4))) }
        }

    fun rename(slot: String, name: String) {
        val n = name.trim().ifEmpty { return }
        writableDatabase.execSQL("UPDATE vault SET name = ? WHERE slot = ?", arrayOf<Any>(n, slot))
    }

    /** A decrypted copy in `cache/vault_open`, wiped when the vault locks. Only while unlocked. */
    fun openCopy(item: VaultItem): File {
        check(VaultSession.unlocked.value) { "vault is locked" }
        val dir = VaultRules.openDir(context).apply { mkdirs() }
        val out = File(dir, item.slot + "-" + item.name.replace(Regex("[\\\\/:*?\"<>|]"), "_"))
        if (!out.isFile) out.outputStream().use { crypto().decrypt(fileOf(item.slot), it, item.slot) }
        return out
    }

    /** Decrypts into [target] (a document the user picked); only while unlocked. */
    fun export(item: VaultItem, target: Uri) {
        check(VaultSession.unlocked.value) { "vault is locked" }
        context.contentResolver.openOutputStream(target, "w")?.use { crypto().decrypt(fileOf(item.slot), it, item.slot) }
            ?: error("cannot write $target")
    }

    fun delete(slot: String) {
        fileOf(slot).delete()
        writableDatabase.execSQL("DELETE FROM vault WHERE slot = ?", arrayOf<Any>(slot))
    }

    /** Erases everything (the "forgot my PIN" way out). */
    fun eraseAll() {
        VaultRules.vaultDir(context).deleteRecursively()
        writableDatabase.execSQL("DELETE FROM vault")
    }

    companion object {
        private const val DB_NAME = "ilyp_vault.db"
        @Volatile private var instance: VaultStore? = null

        fun get(context: Context): VaultStore =
            instance ?: synchronized(this) { instance ?: VaultStore(context.applicationContext).also { instance = it } }

        internal fun reset() { instance?.close(); instance = null }
    }
}
