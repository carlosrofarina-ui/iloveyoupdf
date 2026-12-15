package com.iloveyoupdf.app.share

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.MimeTypeMap
import android.widget.Toast
import androidx.core.content.FileProvider
import com.chethan616.clearpdf.R
import java.io.File

/**
 * Share sheet / "Abrir com" for files the app produced. WhatsApp (and most chat apps) only read
 * the file when the grant travels with the intent: `content://` from our FileProvider, the URIs in
 * [Intent.EXTRA_STREAM] **and** in [ClipData], and [Intent.FLAG_GRANT_READ_URI_PERMISSION].
 */
object ShareIntents {

    /** Pure: MIME type from a file name; `application/octet-stream` when unknown. */
    fun mimeFor(name: String): String {
        val ext = name.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "pdf" -> "application/pdf"
            "jpg", "jpeg" -> "image/jpeg"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "txt" -> "text/plain"
            "md" -> "text/markdown"
            "zip" -> "application/zip"
            "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            else -> runCatching { MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) }.getOrNull()
                ?: "application/octet-stream"
        }
    }

    // Pure: one MIME type for several files: the type itself, "image/(any)" for mixed images, "(any)/(any)" otherwise.
    fun commonMime(mimes: List<String>): String {
        val distinct = mimes.distinct()
        if (distinct.size == 1) return distinct[0]
        val tops = distinct.map { it.substringBefore('/') }.distinct()
        return if (tops.size == 1) "${tops[0]}/*" else "*/*"
    }

    /** The SEND / SEND_MULTIPLE intent (not yet wrapped in a chooser). */
    fun send(uris: List<Uri>, mime: String): Intent {
        require(uris.isNotEmpty()) { "nothing to share" }
        val intent = if (uris.size == 1) {
            Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
        } else {
            Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
        }
        intent.type = mime
        intent.clipData = clipOf(uris)
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return intent
    }

    /** "Abrir com": VIEW of [uri] as [mime], read grant included. */
    fun view(uri: Uri, mime: String): Intent = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, mime)
        .also { it.clipData = clipOf(listOf(uri)) }
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)

    /** The chooser around [target]; the grant is repeated on it so the picked app gets it. */
    fun chooser(target: Intent, title: CharSequence?): Intent = Intent.createChooser(target, title).apply {
        clipData = target.clipData
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    private fun clipOf(uris: List<Uri>): ClipData = ClipData.newRawUri("", uris[0]).apply {
        uris.drop(1).forEach { addItem(ClipData.Item(it)) }
    }

    /** A FileProvider `content://` for an app file (`file://` is never handed to other apps). */
    fun contentUri(context: Context, file: File): Uri =
        FileProvider.getUriForFile(context, context.packageName + ".provider", file)

    /** A shareable form of a stored URI string: `file://` becomes a FileProvider URI. */
    fun shareableUri(context: Context, uri: Uri): Uri =
        if (uri.scheme == "file") uri.path?.let { contentUri(context, File(it)) } ?: uri else uri

    // ── Actions (never crash: a failure is a toast) ──

    fun shareFiles(context: Context, files: List<File>, mime: String? = null) = guarded(context) {
        val uris = files.map { contentUri(context, it) }
        val type = mime ?: commonMime(files.map { mimeFor(it.name) })
        context.startActivity(chooser(send(uris, type), context.getString(R.string.ilyp_share_file_title)))
    }

    fun shareUris(context: Context, uris: List<Uri>, mime: String) = guarded(context) {
        val list = uris.map { shareableUri(context, it) }
        context.startActivity(chooser(send(list, mime), context.getString(R.string.ilyp_share_file_title)))
    }

    fun openWith(context: Context, uri: Uri, mime: String) = guarded(context) {
        val target = view(shareableUri(context, uri), mime)
        context.startActivity(chooser(target, context.getString(R.string.ilyp_open_with)))
    }

    fun openFileWith(context: Context, file: File, mime: String? = null) =
        openWith(context, contentUri(context, file), mime ?: mimeFor(file.name))

    private inline fun guarded(context: Context, block: () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            Toast.makeText(context, R.string.ilyp_share_failed, Toast.LENGTH_LONG).show()
        }
    }
}
