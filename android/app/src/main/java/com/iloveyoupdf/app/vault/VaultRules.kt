package com.iloveyoupdf.app.vault

import android.content.Context
import android.net.Uri
import java.io.File

/**
 * Where vault data lives and what must never leak out of it. Vault files (encrypted, under
 * `files/vault`) and the decrypted copies made only while the vault is open (`cache/vault_open`)
 * stay out of the history, its search index, the recent files, the widget and the shortcuts:
 * every one of those goes through [HistoryRepository.record] / `RecentFilesManager.addRecent`,
 * which ask [isVaultUri] first.
 */
object VaultRules {
    const val VAULT_DIR = "vault"
    const val OPEN_DIR = "vault_open"

    fun vaultDir(context: Context) = File(context.filesDir, VAULT_DIR)
    fun openDir(context: Context) = File(context.cacheDir, OPEN_DIR)

    fun isVaultUri(context: Context, uri: Uri): Boolean =
        isVaultUri(uri.toString(), vaultDir(context).absolutePath, openDir(context).absolutePath)

    /** Pure: is [uri] a file inside one of the vault directories (also through `..` tricks)? */
    fun isVaultUri(uri: String, vaultPath: String, openPath: String): Boolean {
        val parsed = runCatching { java.net.URI(uri) }.getOrNull()
        val path = when {
            parsed?.scheme == "file" -> parsed.path
            parsed?.scheme == null && uri.startsWith("/") -> uri
            // our FileProvider exposes app files as content://<authority>/<root>/...; never vault ones
            parsed?.scheme == "content" -> return uri.contains("/$VAULT_DIR/") || uri.contains("/$OPEN_DIR/")
            else -> return false
        } ?: return false
        val canonical = File(path).normalize().absolutePath
        return listOf(vaultPath, openPath).any { root ->
            val r = File(root).normalize().absolutePath
            canonical == r || canonical.startsWith(r + File.separator)
        }
    }
}
