package com.iloveyoupdf.app.share

import android.net.Uri
import java.io.File

/**
 * Refuses URIs that another app hands us (VIEW / SEND / SEND_MULTIPLE) but that point back into
 * this app's own private storage. Without it, a malicious app could send
 * `file:///data/data/com.iloveyoupdf.app/cache/vault-open/…` or a `content://` URI of our own
 * FileProvider and make the app open, share or upload one of its private files (decrypted vault
 * copies, saved signatures, the database) on the user's next tap.
 *
 * Pure (strings only) so it is unit-tested without a device.
 */
object IncomingUriGuard {
    private val ALLOWED_SCHEMES = setOf("content", "file")

    /**
     * @param packageName this app's package (our providers' authorities start with it)
     * @param privateDirs this app's private roots (dataDir, filesDir, cacheDir…), absolute paths
     */
    fun isAllowed(scheme: String?, authority: String?, path: String?, packageName: String, privateDirs: List<String>): Boolean {
        val s = scheme?.lowercase() ?: return false
        if (s !in ALLOWED_SCHEMES) return false
        if (s == "content") {
            val a = authority?.lowercase() ?: return false
            return a != packageName.lowercase() && !a.startsWith(packageName.lowercase() + ".")
        }
        val p = path ?: return false
        if (p.isEmpty()) return false
        val canonical = runCatching { File(p).canonicalPath }.getOrNull() ?: return false
        if (canonical.startsWith("/proc/") || canonical.startsWith("/sys/")) return false
        // /data/data/<pkg>, /data/user/<n>/<pkg>, /data/user_de/<n>/<pkg>: never ours to receive.
        if (canonical.split('/').any { it == packageName }) return false
        return privateDirs.none { root ->
            val r = runCatching { File(root).canonicalPath }.getOrDefault(root).trimEnd('/')
            r.isNotEmpty() && (canonical == r || canonical.startsWith("$r/"))
        }
    }

    fun isAllowed(uri: Uri, packageName: String, privateDirs: List<String>): Boolean =
        isAllowed(uri.scheme, uri.authority, uri.path, packageName, privateDirs)

    fun isAllowed(context: android.content.Context, uri: Uri): Boolean {
        val dirs = listOfNotNull(
            context.applicationInfo?.dataDir,
            context.filesDir?.absolutePath,
            context.cacheDir?.absolutePath,
            context.noBackupFilesDir?.absolutePath,
            context.codeCacheDir?.absolutePath,
        )
        return isAllowed(uri, context.packageName, dirs)
    }
}
