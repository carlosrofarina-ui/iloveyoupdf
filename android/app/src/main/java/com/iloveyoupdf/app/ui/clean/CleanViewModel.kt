package com.iloveyoupdf.app.ui.clean

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.clean.Chapter
import com.iloveyoupdf.app.clean.CleanLogic
import com.iloveyoupdf.app.clean.Mark
import com.iloveyoupdf.app.clean.Sensitivity
import com.iloveyoupdf.app.ui.ResultFiles
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineNode
import com.tom_roush.pdfbox.text.PDFTextStripper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** One analysed page: thumbnail, ink share, text and picture hash. */
class PageInfo(val thumb: Bitmap, val ink: Double, val text: String, val textChars: Int, val hash: Long)

data class CleanState(
    val name: String? = null,
    val total: Int = 0,
    val progress: Int? = null,
    val pages: List<PageInfo>? = null,
    val sensitivity: Sensitivity = Sensitivity.MEDIUM,
    val removed: Set<Int> = emptySet(),
    val groups: List<List<Int>> = emptyList(),
    val marks: List<Mark>? = null,
    val level: Int = 1,
    val mb: String = "10",
    val busy: Boolean = false,
    val error: Int? = null,
    val result: File? = null,
    val parts: List<Pair<Int, Long>>? = null,
    val oversized: List<Int> = emptyList(),
)

/** Blank/duplicate removal and split by size/bookmarks, on the device (PdfRenderer + PdfBox). */
class CleanViewModel(app: Application) : AndroidViewModel(app) {
    private val _state = MutableStateFlow(CleanState())
    val state: StateFlow<CleanState> = _state.asStateFlow()
    private var source: File? = null
    var toolId: String = ""

    private val app get() = getApplication<Application>()
    private val base get() = (_state.value.name ?: "doc").substringBeforeLast('.')

    fun chapters(s: CleanState = _state.value): List<Chapter> = s.marks?.let { CleanLogic.chapterRanges(it, s.level, s.total) } ?: emptyList()
    fun names(s: CleanState = _state.value): List<String> = CleanLogic.fileNames(chapters(s).map { it.title }, base)
    fun limitMb(s: CleanState = _state.value): Double? = s.mb.replace(',', '.').toDoubleOrNull()?.takeIf { it > 0 }

    fun open(uri: Uri) = viewModelScope.launch {
        val up = ResultFiles.upload(app, uri)
        _state.value = CleanState(name = up.name, sensitivity = _state.value.sensitivity, mb = _state.value.mb)
        val ok = runCatching {
            withContext(Dispatchers.IO) {
                val f = File(app.cacheDir, "clean-in.pdf")
                app.contentResolver.openInputStream(uri)!!.use { i -> f.outputStream().use { i.copyTo(it) } }
                source = f
                PDFBoxResourceLoader.init(app.applicationContext)
                when (toolId) {
                    "split-pdf-by-bookmarks" -> com.kyant.pdfcore.io.PdfLoad.load(f).use { doc ->
                        _state.update { it.copy(total = doc.numberOfPages, marks = outline(doc)) }
                    }
                    "split-pdf-by-size" -> com.kyant.pdfcore.io.PdfLoad.load(f).use { doc -> _state.update { it.copy(total = doc.numberOfPages) } }
                    else -> analyze(f)
                }
            }
        }.isSuccess
        if (!ok) _state.update { it.copy(name = null, progress = null, error = R.string.ilyp_clean_bad_pdf) }
    }

    private fun analyze(f: File) {
        val texts = com.kyant.pdfcore.io.PdfLoad.load(f).use { doc ->
            (1..doc.numberOfPages).map { p -> PDFTextStripper().apply { startPage = p; endPage = p }.getText(doc) }
        }
        val out = mutableListOf<PageInfo>()
        ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
            PdfRenderer(fd).use { r ->
                _state.update { it.copy(total = r.pageCount, progress = 0) }
                for (i in 0 until r.pageCount) r.openPage(i).use { p ->
                    val scale = 240f / maxOf(p.width, p.height)
                    val w = (p.width * scale).toInt().coerceAtLeast(1); val h = (p.height * scale).toInt().coerceAtLeast(1)
                    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }
                    p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    val px = IntArray(w * h).also { bmp.getPixels(it, 0, w, 0, 0, w, h) }
                    val tiny = Bitmap.createScaledBitmap(bmp, 9, 8, true)
                    val tp = IntArray(72).also { tiny.getPixels(it, 0, 9, 0, 0, 9, 8) }
                    tiny.recycle()
                    val gray = IntArray(72) { k -> val c = tp[k]; ((0.299 * ((c shr 16) and 0xFF)) + 0.587 * ((c shr 8) and 0xFF) + 0.114 * (c and 0xFF)).toInt() }
                    val text = texts.getOrElse(i) { "" }
                    out += PageInfo(bmp, CleanLogic.inkRatio(px, w, h), text, text.count { !it.isWhitespace() }, CleanLogic.dHash(gray))
                    _state.update { it.copy(progress = i + 1) }
                }
            }
        }
        val groups = if (toolId == "remove-duplicate-pages") CleanLogic.duplicateGroups(out.map { it.text to it.hash }) else emptyList()
        _state.update { it.copy(pages = out, groups = groups, progress = null) }
        recompute()
    }

    private fun outline(doc: PDDocument): List<Mark> {
        val marks = mutableListOf<Mark>()
        fun walk(node: PDOutlineNode, level: Int) {
            for (item in node.children()) {
                val page = runCatching { item.findDestinationPage(doc)?.let { doc.pages.indexOf(it) } }.getOrNull()
                if (page != null && page >= 0) marks += Mark(item.title.orEmpty().trim(), level, page)
                walk(item, level + 1)
            }
        }
        doc.documentCatalog.documentOutline?.let { walk(it, 1) }
        return marks
    }

    private fun recompute() = _state.update { s ->
        val pages = s.pages ?: return@update s
        val removed = if (toolId == "remove-blank-pages") pages.indices.filter { CleanLogic.isBlank(pages[it].ink, pages[it].textChars, s.sensitivity) }.toSet()
        else s.groups.flatMap { it.drop(1) }.toSet()
        s.copy(removed = removed, result = null)
    }

    fun setSensitivity(v: Sensitivity) { _state.update { it.copy(sensitivity = v) }; recompute() }
    fun toggle(i: Int) = _state.update { s -> s.copy(removed = if (i in s.removed) s.removed - i else s.removed + i, result = null) }
    fun setLevel(l: Int) = _state.update { it.copy(level = l, result = null) }
    fun setMb(v: String) = _state.update { it.copy(mb = v, result = null, parts = null, oversized = emptyList()) }

    fun run() = viewModelScope.launch {
        val src = source ?: return@launch
        val s = _state.value
        if (toolId == "remove-blank-pages" || toolId == "remove-duplicate-pages") {
            if (s.removed.isEmpty()) return@launch _state.update { it.copy(error = R.string.ilyp_clean_nothing) }
            if (s.removed.size >= s.total) return@launch _state.update { it.copy(error = R.string.ilyp_clean_keep_one) }
        }
        if (toolId == "split-pdf-by-size" && limitMb(s) == null) return@launch _state.update { it.copy(error = R.string.ilyp_clean_size_bad) }
        _state.update { it.copy(busy = true, error = null) }
        val dir = ResultFiles.resultsDir(app).apply { mkdirs() }
        val res = runCatching {
            withContext(Dispatchers.IO) {
                com.kyant.pdfcore.io.PdfLoad.load(src).use { doc ->
                    when (toolId) {
                        "remove-blank-pages", "remove-duplicate-pages" -> {
                            for (i in (0 until doc.numberOfPages).reversed()) if (i in s.removed) doc.removePage(i)
                            File(dir, "$base-${if (toolId == "remove-blank-pages") "no-blanks" else "no-duplicates"}.pdf").also { doc.save(it) }
                        }
                        "split-pdf-by-size" -> splitBySize(doc, (limitMb(s)!! * 1024 * 1024).toLong(), dir)
                        else -> zip(File(dir, "$base-chapters.zip"), chapters(s).zip(names(s)).map { (c, n) -> n to bytes(doc, (c.start..c.end).toList()) })
                    }
                }
            }
        }
        _state.update { it.copy(busy = false, result = res.getOrNull(), error = if (res.isFailure) R.string.ilyp_clean_bad_pdf else null) }
    }

    private fun bytes(doc: PDDocument, pages: List<Int>): ByteArray = PDDocument().use { out ->
        for (i in pages) out.importPage(doc.getPage(i))
        ByteArrayOutputStream().also { out.save(it) }.toByteArray()
    }

    private fun splitBySize(doc: PDDocument, limit: Long, dir: File): File {
        val n = doc.numberOfPages
        val sizes = (0 until n).map { bytes(doc, listOf(it)).size.toLong() }
        val queue = ArrayDeque(CleanLogic.planBySize(sizes, limit).chunks)
        val parts = mutableListOf<Pair<List<Int>, ByteArray>>()
        while (queue.isNotEmpty()) {
            val pages = queue.removeFirst()
            val data = bytes(doc, pages)
            if (data.size > limit && pages.size > 1) {
                val h = (pages.size + 1) / 2
                queue.addFirst(pages.drop(h)); queue.addFirst(pages.take(h))
                continue
            }
            parts += pages to data
        }
        val pad = maxOf(2, parts.size.toString().length)
        _state.update { st -> st.copy(parts = parts.map { it.first.size to it.second.size.toLong() }, oversized = parts.filter { it.second.size > limit }.map { it.first.first() + 1 }) }
        return zip(File(dir, "$base-parts.zip"), parts.mapIndexed { i, p -> "$base-${(i + 1).toString().padStart(pad, '0')}.pdf" to p.second })
    }

    private fun zip(file: File, entries: List<Pair<String, ByteArray>>): File {
        ZipOutputStream(file.outputStream()).use { z -> for ((n, d) in entries) { z.putNextEntry(ZipEntry(n)); z.write(d); z.closeEntry() } }
        return file
    }

    fun reset() { source?.delete(); source = null; _state.value = CleanState() }
    override fun onCleared() { source?.delete() }
}
