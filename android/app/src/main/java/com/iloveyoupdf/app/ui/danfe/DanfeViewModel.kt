package com.iloveyoupdf.app.ui.danfe

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.danfe.DanfeRenderer
import com.iloveyoupdf.app.danfe.DanfeResult
import com.iloveyoupdf.app.danfe.DanfeWarning
import com.iloveyoupdf.app.danfe.NfeXml
import com.iloveyoupdf.app.history.HistoryRepository
import com.iloveyoupdf.app.ui.ResultFiles
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.nio.charset.Charset
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

sealed interface DanfeEntry {
    val id: Long
    val file: String
    data class Ok(override val id: Long, override val file: String, val kind: String, val number: String, val series: String, val total: String,
                  val key: String, val warnings: List<DanfeWarning>, val pdf: File, val pages: Int) : DanfeEntry
    data class Bad(override val id: Long, override val file: String, val error: Int) : DanfeEntry
}

data class DanfeState(val entries: List<DanfeEntry> = emptyList(), val busy: String? = null, val note: Int? = null)

/** XML de NF-e/NFC-e → DANFE PDF on the device (PdfBox). Nothing is uploaded and SEFAZ is not queried. */
class DanfeViewModel(app: Application) : AndroidViewModel(app) {
    private val _state = MutableStateFlow(DanfeState())
    val state: StateFlow<DanfeState> = _state.asStateFlow()
    private var nextId = 0L

    companion object {
        const val MAX = 50
        private const val MAX_BYTES = 5L * 1024 * 1024
        private val ERRORS = mapOf(
            "XML" to R.string.ilyp_danfe_err_xml, "NOT_NFE" to R.string.ilyp_danfe_err_not_nfe, "VERSION" to R.string.ilyp_danfe_err_version,
            "MODEL" to R.string.ilyp_danfe_err_model, "KEY" to R.string.ilyp_danfe_err_key, "KEY_MISMATCH" to R.string.ilyp_danfe_err_key_mismatch,
            "MISSING" to R.string.ilyp_danfe_err_missing,
        )

        /** Decodes the XML in the encoding its declaration names (UTF-8 by default). */
        fun decode(bytes: ByteArray): String {
            val head = String(bytes, 0, minOf(200, bytes.size), Charsets.ISO_8859_1)
            val enc = Regex("encoding=[\"']([\\w-]+)[\"']", RegexOption.IGNORE_CASE).find(head)?.groupValues?.get(1)
            val cs = enc?.let { runCatching { Charset.forName(it) }.getOrNull() } ?: Charsets.UTF_8
            return String(bytes, cs)
        }
    }

    fun open(uris: List<Uri>) = viewModelScope.launch {
        val app = getApplication<Application>()
        PDFBoxResourceLoader.init(app)
        var note: Int? = null
        val out = mutableListOf<DanfeEntry>()
        for (uri in uris.take(MAX)) {
            val up = ResultFiles.upload(app, uri)
            val id = nextId++
            if (!(up.name.endsWith(".xml", true) || up.mime.endsWith("/xml"))) { note = R.string.ilyp_danfe_only_xml; continue }
            _state.update { it.copy(busy = up.name) }
            out += withContext(Dispatchers.IO) {
                val bytes = runCatching { up.open().use { s -> s.readBytes() } }.getOrNull()
                if (bytes == null || bytes.isEmpty() || bytes.size > MAX_BYTES) return@withContext DanfeEntry.Bad(id, up.name, R.string.ilyp_danfe_err_read)
                when (val r = NfeXml.parse(decode(bytes))) {
                    is DanfeResult.Bad -> DanfeEntry.Bad(id, up.name, ERRORS.getValue(r.error.name))
                    is DanfeResult.Ok -> runCatching {
                        val d = r.danfe
                        val file = File(File(ResultFiles.resultsDir(app), "danfe-$id").apply { mkdirs() }, DanfeRenderer.fileName(d))
                        file.outputStream().use { DanfeRenderer.render(d, it) }
                        // validate before offering it: the file must open with pages
                        val pages = PDDocument.load(file).use { it.numberOfPages }
                        check(pages > 0)
                        DanfeEntry.Ok(id, up.name, if (d.model == "65") "NFC-e" else "NF-e", d.number, d.series, d.totals["vNF"] ?: "", d.key, d.warnings, file, pages)
                    }.getOrElse { DanfeEntry.Bad(id, up.name, R.string.ilyp_danfe_err_render) }
                }
            }
        }
        if (uris.size > MAX) note = R.string.ilyp_danfe_too_many
        _state.update { it.copy(entries = it.entries + out, busy = null, note = note) }
    }

    fun clear() = _state.update { DanfeState() }

    val ok: List<DanfeEntry.Ok> get() = _state.value.entries.filterIsInstance<DanfeEntry.Ok>()

    /** All DANFEs in one ZIP (stored), for sharing or saving. */
    fun zip(): File {
        val app = getApplication<Application>()
        val file = File(ResultFiles.resultsDir(app).apply { mkdirs() }, "danfe-${System.currentTimeMillis() / 1000}.zip")
        val seen = mutableMapOf<String, Int>()
        ZipOutputStream(file.outputStream()).use { z ->
            for (e in ok) {
                val n = (seen[e.pdf.name] ?: 0) + 1; seen[e.pdf.name] = n
                z.putNextEntry(ZipEntry(if (n > 1) e.pdf.name.removeSuffix(".pdf") + "-$n.pdf" else e.pdf.name))
                e.pdf.inputStream().use { it.copyTo(z) }
                z.closeEntry()
            }
        }
        return file
    }

    /** Saves to Downloads/iloveyoupdf and lists it in "Meus PDFs". */
    fun save(file: File, mime: String): Boolean {
        val app = getApplication<Application>()
        val uri = ResultFiles.saveToDownloads(app, file, mime) ?: return false
        HistoryRepository.record(app, uri, file.name, generated = true, sizeBytes = file.length())
        return true
    }
}
