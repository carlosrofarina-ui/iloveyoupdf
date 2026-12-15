package com.iloveyoupdf.app.history

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.io.File

/**
 * Glue between the app and [HistoryStore]: records files (every tool goes through
 * `RecentFilesManager.addRecent`, which calls [record]), indexes their text in the background and
 * deletes files the app owns.
 */
object HistoryRepository {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Max pages read for the search index; enough for names, titles and first pages. */
    private const val MAX_INDEX_PAGES = 30
    private const val MAX_INDEX_CHARS = 200_000

    fun record(context: Context, uri: Uri, name: String, generated: Boolean, sizeBytes: Long = -1) {
        val app = context.applicationContext
        scope.launch {
            runCatching {
                val store = HistoryStore.get(app)
                val id = store.record(
                    uri.toString(), name,
                    if (generated) HistoryItem.SOURCE_GENERATED else HistoryItem.SOURCE_OPENED,
                    sizeBytes, app.contentResolver.getType(uri),
                )
                if (generated) com.iloveyoupdf.app.widget.QuickWidget.refresh(app)
                if (store.get(id)?.hasText == false) index(app, id)
            }
        }
    }

    /** Reads the text of item [id] (sidecar OCR `.txt`, else the PDF's text layer) into the index. */
    fun index(context: Context, id: Long) {
        val store = HistoryStore.get(context)
        val item = store.get(id) ?: return
        val text = extractText(context, Uri.parse(item.uri), item.name).take(MAX_INDEX_CHARS)
        if (text.isNotBlank()) store.setText(id, text)
    }

    /** The scanner writes its OCR next to the PDF as `<name>.txt`; otherwise PDFBox's text. */
    fun extractText(context: Context, uri: Uri, name: String): String {
        if (uri.scheme == "file") {
            val f = File(uri.path.orEmpty())
            val side = File(f.parentFile, f.nameWithoutExtension + ".txt")
            if (side.isFile) return side.readText()
        }
        if (!name.lowercase().endsWith(".pdf") && context.contentResolver.getType(uri) != "application/pdf") return ""
        return runCatching {
            PDFBoxResourceLoader.init(context.applicationContext)
            context.contentResolver.openInputStream(uri)?.use { input ->
                PDDocument.load(input).use { doc ->
                    PDFTextStripper().apply { startPage = 1; endPage = minOf(doc.numberOfPages, MAX_INDEX_PAGES) }.getText(doc)
                }
            }.orEmpty()
        }.getOrDefault("")
    }

    /**
     * Deletes the entry and, when [alsoFile], the file itself if the app can: its own files
     * (file://) or a document URI it was granted. Returns whether the file is gone.
     */
    fun delete(context: Context, item: HistoryItem, alsoFile: Boolean): Boolean {
        val uri = Uri.parse(item.uri)
        val gone = if (!alsoFile) false else runCatching {
            when (uri.scheme) {
                "file" -> File(uri.path.orEmpty()).let { f ->
                    File(f.parentFile, f.nameWithoutExtension + ".txt").delete()
                    f.delete()
                }
                "content" -> DocumentsContract.deleteDocument(context.contentResolver, uri)
                else -> false
            }
        }.getOrDefault(false)
        HistoryStore.get(context).delete(item.id)
        com.chethan616.clearpdf.data.repository.RecentFilesManager.removeRecent(context, uri)
        return gone
    }
}
