package com.iloveyoupdf.app.reader

import android.content.Context
import android.net.Uri
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageDestination
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineNode

/** Reads the PDF's own table of contents (bookmarks/outline) with PdfBox. */
object PdfOutline {
    private const val MAX_ENTRIES = 2000
    private const val MAX_DEPTH = 8

    /** Blocking: call off the main thread. Empty when the document has no outline or can't be read. */
    fun read(context: Context, uri: Uri): List<OutlineEntry> = runCatching {
        com.kyant.pdfcore.internal.PdfBox.ensureInitialized(context)
        context.contentResolver.openInputStream(uri)?.use { input ->
            com.kyant.pdfcore.io.PdfLoad.load(input).use { read(it) }
        }.orEmpty()
    }.getOrDefault(emptyList())

    fun read(doc: PDDocument): List<OutlineEntry> {
        val root = doc.documentCatalog.documentOutline ?: return emptyList()
        val out = mutableListOf<OutlineEntry>()
        fun walk(node: PDOutlineNode, depth: Int) {
            for (item in node.children()) {
                if (out.size >= MAX_ENTRIES) return
                val page = pageOf(doc, item)
                val title = item.title?.trim().orEmpty()
                if (title.isNotEmpty() && page != null) out += OutlineEntry(title, page, depth)
                if (depth < MAX_DEPTH) walk(item, depth + 1)
            }
        }
        walk(root, 0)
        return out
    }

    private fun pageOf(doc: PDDocument, item: PDOutlineItem): Int? = runCatching {
        val dest = item.destination
            ?: (item.action as? com.tom_roush.pdfbox.pdmodel.interactive.action.PDActionGoTo)?.destination
        val resolved = when (dest) {
            is PDPageDestination -> dest
            is com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDNamedDestination ->
                doc.documentCatalog.findNamedDestinationPage(dest)
            else -> null
        } ?: return@runCatching null
        val idx = resolved.retrievePageNumber()
        if (idx >= 0) idx else resolved.page?.let { doc.pages.indexOf(it) }?.takeIf { it >= 0 }
    }.getOrNull()
}
