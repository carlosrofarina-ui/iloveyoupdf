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
import com.iloveyoupdf.app.scan.ScanFailure
import com.iloveyoupdf.app.scan.ScanImageProcessor
import com.iloveyoupdf.app.scan.ScanMode
import com.iloveyoupdf.app.relaysend.LiveLink
import com.iloveyoupdf.app.relaysend.LivePage
import com.iloveyoupdf.app.relaysend.LiveQueue
import com.iloveyoupdf.app.relaysend.LiveSender
import com.iloveyoupdf.app.relaysend.RelaySettings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withTimeoutOrNull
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
    /** Why the last add/export failed (null: no error); picks the message shown in red. */
    val error: ScanFailure.Kind? = null,
    /** Technical report of that failure (sanitized), for "Compartilhar relatório". */
    val errorReport: String? = null,
    /** "Enviar ao vivo para o computador": null when off. */
    val live: LiveUi? = null,
)

enum class LiveStatus { CONNECTING, LIVE, RETRYING, ENDED, INVALID }

data class LiveUi(val status: LiveStatus, val sent: Int = 0, val pending: Int = 0, val batchSent: Int = 0, val failed: Int = 0)

class ScannerViewModel(app: Application) : AndroidViewModel(app) {
    private val ids = AtomicLong(1)
    private val _state = MutableStateFlow(ScannerState())
    val state: StateFlow<ScannerState> = _state

    /** Adds camera or gallery images; [replaceId] swaps one page out (retake). */
    fun add(uris: List<Uri>, replaceId: Long? = null) {
        if (uris.isEmpty()) return
        viewModelScope.launch {
            _state.update { it.copy(busy = true) }
            var failure: Throwable? = null
            val decoded = withContext(Dispatchers.IO) {
                val mode = _state.value.mode
                uris.mapNotNull { uri ->
                    runCatching {
                        val src = ScanImageProcessor.decodeOrThrow(getApplication(), uri, PREVIEW_SIDE)
                        ScanPage(ids.getAndIncrement(), uri, src, editFor(src, PageEdit(), mode))
                    }.onFailure { failure = it }.getOrNull()
                }
            }
            val report = failure?.let { report("scanner/add", it) }
            _state.update { s ->
                val pages = if (replaceId != null) {
                    s.pages.flatMap { if (it.id == replaceId) decoded.take(1).map { n -> n.copy(edit = it.edit).withEdit(it.edit) } else listOf(it) }
                } else s.pages + decoded
                // some images failed but others were added: still say so (they are missing)
                s.copy(pages = pages, busy = false, results = emptyList(),
                    error = failure?.let { ScanFailure.kindOf(it) }, errorReport = report)
            }
            // live: every confirmed page goes to the computer at once (a retake is sent as a new page)
            if (liveJob?.isActive == true) decoded.forEach { toEncode.trySend(it) }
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
            _state.update { it.copy(busy = true, error = null, errorReport = null) }
            val result = withContext(Dispatchers.Default) {
                runCatching {
                    val app = getApplication<Application>()
                    // kept (not cache): the history lists every scan until the user deletes it
                    val dir = File(app.filesDir, "scans")
                    ScanExporter(app, dir).export(
                        s.pages.map { page ->
                            {
                                // Full-resolution source for the PDF, downscaled by the chosen quality.
                                // Out of memory on a huge photo → once more at half the size.
                                try {
                                    val full = page.uri?.let { ScanImageProcessor.decodeOrThrow(app, it, FULL_SIDE) } ?: page.source
                                    ScanImageProcessor.apply(full, page.edit, s.settings.quality)
                                } catch (_: OutOfMemoryError) {
                                    System.gc()
                                    val half = page.uri?.let { ScanImageProcessor.decodeOrThrow(app, it, FULL_SIDE / 2) } ?: page.source
                                    ScanImageProcessor.apply(half, page.edit, s.settings.quality)
                                }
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
                }
            }
            val files = result.getOrNull()
            val failure = result.exceptionOrNull()
            files?.forEach { f ->
                com.iloveyoupdf.app.history.HistoryRepository.record(getApplication(), android.net.Uri.fromFile(f), f.name, generated = true, sizeBytes = f.length())
            }
            val report = failure?.let { report("scanner/export", it) }
            _state.update {
                it.copy(busy = false, results = files.orEmpty(), error = failure?.let(ScanFailure::kindOf), errorReport = report)
            }
        }
    }

    /** Logs the real error (stack trace only, sanitized) for "Compartilhar relatório". */
    private fun report(where: String, error: Throwable): String? = runCatching {
        android.util.Log.w("ilyp-scan", "$where failed", error)
        com.iloveyoupdf.app.crash.CrashReporter.saveHandled(getApplication(), where, error)
    }.getOrNull()

    // ── live sending (site: "Escanear com o celular") ──

    private var liveJob: Job? = null
    private var toEncode = Channel<ScanPage>(Channel.UNLIMITED)
    private val wake = Channel<Unit>(Channel.CONFLATED)

    /** [raw] is the QR the user just read. Pages already in the document go first, in order. */
    fun startLive(raw: String) {
        val target = LiveLink.parse(raw, RelaySettings.servers(getApplication()))
        if (target == null) { _state.update { it.copy(live = LiveUi(LiveStatus.INVALID)) }; return }
        liveJob?.cancel()
        toEncode = Channel(Channel.UNLIMITED)
        val sender = LiveSender(target)
        val queue = LiveQueue { p -> sender.send(p.jpeg, p.key) }
        fun publish(status: LiveStatus) = _state.update {
            it.copy(live = LiveUi(status, queue.sent, queue.pending(), queue.batchSent, queue.failed))
        }
        publish(LiveStatus.CONNECTING)
        liveJob = viewModelScope.launch(Dispatchers.IO) {
            val session = coroutineContext[Job]!!
            when (sender.check()) {
                false -> { publish(LiveStatus.INVALID); return@launch }
                null -> publish(LiveStatus.RETRYING)
                true -> publish(LiveStatus.LIVE)
            }
            _state.value.pages.forEach { toEncode.trySend(it) }
            // encode in order (one at a time), then queue
            launch(Dispatchers.Default) {
                for (page in toEncode) {
                    encode(page)?.let { queue.add(LivePage(it)); wake.trySend(Unit) }
                }
            }
            // heartbeat: "celular conectado" and "enviando 2/3" on the computer
            launch {
                while (isActive) {
                    val pending = queue.pending()
                    val ok = if (pending > 0) sender.ping(queue.batchSent, queue.batchSent + pending) else sender.ping()
                    if (ok == false) { publish(LiveStatus.ENDED); session.cancel(); return@launch }
                    delay(10_000)
                }
            }
            while (isActive) {
                when (val step = queue.step()) {
                    LiveQueue.Step.Idle -> { publish(LiveStatus.LIVE); wake.receive() }
                    LiveQueue.Step.Progress -> publish(LiveStatus.LIVE)
                    is LiveQueue.Step.Wait -> { publish(LiveStatus.RETRYING); withTimeoutOrNull(step.millis) { wake.receive() } }
                    LiveQueue.Step.Stop -> { publish(LiveStatus.ENDED); break }
                }
            }
            toEncode.close()
            session.cancelChildren()
        }
    }

    fun stopLive() {
        liveJob?.cancel()
        liveJob = null
        _state.update { it.copy(live = null) }
    }

    /** The page as the computer should receive it: cropped/straightened/filtered, JPEG. */
    private fun encode(page: ScanPage): ByteArray? = runCatching {
        val app = getApplication<Application>()
        val full = page.uri?.let { ScanImageProcessor.decode(app, it, FULL_SIDE) } ?: page.source
        val bmp = ScanImageProcessor.apply(full, page.edit, ImageQuality.MEDIUM)
        java.io.ByteArrayOutputStream().use { out -> bmp.compress(Bitmap.CompressFormat.JPEG, 85, out); out.toByteArray() }
    }.getOrNull()

    companion object {
        const val PREVIEW_SIDE = 1200
        val FULL_SIDE = ImageQuality.MEDIUM.maxSide * 2
    }
}
