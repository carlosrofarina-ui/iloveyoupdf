package com.iloveyoupdf.app.ui

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import com.iloveyoupdf.app.api.UploadFile
import java.io.File

/** Picked files in, results out: SAF reads, Downloads/SAF writes, share sheet. */
object ResultFiles {
    fun resultsDir(context: Context) = File(context.cacheDir, "results")

    fun upload(context: Context, uri: Uri): UploadFile {
        val cr = context.contentResolver
        var name = uri.lastPathSegment?.substringAfterLast('/') ?: "file"
        var size = -1L
        cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                c.getString(0)?.let { name = it }
                if (!c.isNull(1)) size = c.getLong(1)
            }
        }
        val mime = cr.getType(uri) ?: "application/octet-stream"
        return UploadFile(name, mime, size) { cr.openInputStream(uri) ?: error("cannot open $uri") }
    }

    fun copyTo(context: Context, file: File, target: Uri) {
        context.contentResolver.openOutputStream(target)?.use { out -> file.inputStream().use { it.copyTo(out) } }
    }

    /** Saves into Downloads/iloveyoupdf; returns the new Uri (null on failure). */
    fun saveToDownloads(context: Context, file: File, mime: String): Uri? = runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/iloveyoupdf")
            }
            val uri = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return null
            copyTo(context, file, uri)
            uri
        } else {
            @Suppress("DEPRECATION")
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "iloveyoupdf").apply { mkdirs() }
            val out = File(dir, file.name)
            file.copyTo(out, overwrite = true)
            Uri.fromFile(out)
        }
    }.getOrNull()

    fun contentUri(context: Context, file: File): Uri =
        FileProvider.getUriForFile(context, context.packageName + ".provider", file)

    fun share(context: Context, file: File, mime: String) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mime
            putExtra(Intent.EXTRA_STREAM, contentUri(context, file))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(send, file.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** One share sheet for several files (batch scans). */
    fun shareAll(context: Context, files: List<File>, mime: String) {
        if (files.size == 1) return share(context, files[0], mime)
        val send = Intent(Intent.ACTION_SEND_MULTIPLE).apply {
            type = mime
            putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(files.map { contentUri(context, it) }))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Android's print screen for a generated PDF; false if printing isn't available. */
    fun print(context: Context, file: File): Boolean =
        com.chethan616.clearpdf.utils.PdfPrint.print(context, contentUri(context, file), file.nameWithoutExtension)

    fun open(context: Context, file: File, mime: String) {
        val view = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(contentUri(context, file), mime)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(view) }
    }
}
