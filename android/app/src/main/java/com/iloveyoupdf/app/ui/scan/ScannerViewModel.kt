package com.iloveyoupdf.app.ui.scan

import android.app.Application
import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.iloveyoupdf.app.scan.ExportSettings
import com.iloveyoupdf.app.scan.ImageQuality
import com.iloveyoupdf.app.scan.PageEdit
import com.iloveyoupdf.app.scan.ScanExporter
import com.iloveyoupdf.app.scan.ScanImageProcessor
import com.iloveyoupdf.app.scan.ScanMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.atomic.AtomicLong

/** One page of the document being scanned: its source image, a small decoded copy, and the edit. */
data class ScanPage(
    val id: Long,
    val uri: Uri?,
    val source: Bitmap,
    val edit: PageEdit = PageEdit(),
    val preview: ImageBitmap = ScanImageProcessor.apply(source, edit).asImageBitmap(),
) {
    fun withEdit(e: PageEdit) = copy(edit = e, preview = ScanImageProcessor.apply(source, e).asImageBitmap())
}

data class ScannerState(
    val pages: List<ScanPage> = emptyList(),
    val settings: ExportSettings = ExportSettings(),
    val mode: ScanMode = ScanMode.DOCUMENT,
    val editingId: Long? = null,
    val busy: Boolean = false,
    val results: List<File> = emptyList(),
    val error: Boolean = false,
)

class ScannerViewModel(app: Application) : AndroidViewModel(app) {
    private val ids = AtomicLong(1)
    private val _state = MutableStateFlow(ScannerState())
    val state: StateFlow<ScannerState> = _state

    /** Adds camera or gallery images; [replaceId] swaps one page out (retake). */
    fun add(uris: List<Uri>, replaceId: Long? = null) {
        if (uris.isEmpty()) return
        viewModelScope.launch {
            _state.update { it.copy(busy = true) }
            val decoded = withContext(Dispatchers.IO) {
                val mode = _state.value.mode
                uris.mapNotNull { uri ->
                    ScanImageProcessor.decode(getApplication(), uri, PREVIEW_SIDE)?.let { src ->
                        ScanPage(ids.getAndIncrement(), uri, src, editFor(src, PageEdit(), mode))
                    }
                }
            }
            _state.update { s ->
                val pages = if (replaceId != null) {
                    s.pages.flatMap { if (it.id == replaceId) decoded.take(1).map { n -> n.copy(edit = it.edit).withEdit(it.edit) } else listOf(it) }
                } else s.pages + decoded
                s.copy(pages = pages, busy = false, results = emptyList(), error = decoded.isEmpty())
            }
        }
    }

    fun remove(id: Long) = _state.update { s -> s.copy(pages = s.pages.filterNot { it.id == id }, results = emptyList()) }

    fun move(id: Long, delta: Int) = _state.update { s ->
        val i = s.pages.indexOfFirst { it.id == id }
        val j = i + delta
        if (i < 0 || j !in s.pages.indices) s else s.copy(pages = s.pages.toMutableList().apply { add(j, removeAt(i)) }, results = emptyList())
    }

    fun startEdit(id: Long?) = _state.update { it.copy(editingId = id) }

    /** Applies [edit] to one page, or (filter / rotation / crop alike) to every page. */
    fun applyEdit(id: Long, edit: PageEdit, toAll: Boolean) = _state.update { s ->
        s.copy(
            pages = s.pages.map { if (toAll || it.id == id) it.withEdit(edit) else it },
            editingId = null,
            results = emptyList(),
        )
    }

    /** Document-wide mode; Slides also looks for the screen in each page and crops to it. */
    fun setMode(mode: ScanMode) {
        viewModelScope.launch {
            val pages = withContext(Dispatchers.Default) {
                _state.value.pages.map { p -> p.withEdit(editFor(p.source, p.edit, mode)) }
            }
            _state.update { it.copy(mode = mode, pages = pages, results = emptyList()) }
        }
    }

    private fun editFor(src: Bitmap, edit: PageEdit, mode: ScanMode): PageEdit {
        val crop = when {
            mode == ScanMode.SLIDES && edit.crop.isFull -> ScanImageProcessor.detectScreen(src) ?: edit.crop
            else -> edit.crop
        }
        return edit.copy(mode = mode, crop = crop)
    }

    fun settings(settings: ExportSettings) = _state.update { it.copy(settings = settings, results = emptyList()) }

    fun export() {
        val s = _state.value
        if (s.pages.isEmpty() || s.busy) return
        viewModelScope.launch {
            _state.update { it.copy(busy = true, error = false) }
            val files = withContext(Dispatchers.Default) {
                runCatching {
                    val app = getApplication<Application>()
                    // kept (not cache): the history lists every scan until the user deletes it
                    val dir = File(app.filesDir, "scans")
                    ScanExporter(app, dir).export(
                        s.pages.map { page ->
                            {
                                // Full-resolution source for the PDF, downscaled by the chosen quality.
                                val full = page.uri?.let { ScanImageProcessor.decode(app, it, FULL_SIDE) } ?: page.source
                                ScanImageProcessor.apply(full, page.edit, s.settings.quality)
                            }
                        },
                        s.settings,
                        mode = s.mode,
                        ocr = { bmp ->
                            kotlinx.coroutines.runBlocking {
                                com.chethan616.clearpdf.data.repository.PdfServiceLocator.ocrService.recognize(app, bmp).words
                                    .map { com.kyant.pdfcore.searchable.InvisibleWord(it.text, it.left, it.top, it.right, it.bottom) }
                            }
                        },
                    )
                }.getOrNull()
            }
            files?.forEach { f ->
                com.iloveyoupdf.app.history.HistoryRepository.record(getApplication(), android.net.Uri.fromFile(f), f.name, generated = true, sizeBytes = f.length())
            }
            _state.update { it.copy(busy = false, results = files.orEmpty(), error = files == null) }
        }
    }

    companion object {
        const val PREVIEW_SIDE = 1200
        val FULL_SIDE = ImageQuality.MEDIUM.maxSide * 2
    }
}
