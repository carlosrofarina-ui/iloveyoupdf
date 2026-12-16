package com.iloveyoupdf.app.ui.invoice

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.chethan616.clearpdf.R
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.iloveyoupdf.app.history.HistoryRepository
import com.iloveyoupdf.app.invoice.Boletos
import com.iloveyoupdf.app.invoice.Code
import com.iloveyoupdf.app.invoice.Column
import com.iloveyoupdf.app.invoice.Confidence
import com.iloveyoupdf.app.invoice.Evidence
import com.iloveyoupdf.app.invoice.InvoiceExport
import com.iloveyoupdf.app.invoice.InvoiceReader
import com.iloveyoupdf.app.invoice.InvoiceRow
import com.iloveyoupdf.app.invoice.Source
import com.iloveyoupdf.app.ui.ResultFiles
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.coroutines.resume

/** A message for the user: a string resource and its argument. */
data class InvoiceNote(val res: Int, val arg: String = "", val error: Boolean = true)

data class InvoiceState(
    val rows: List<InvoiceRow> = emptyList(),
    val busy: String? = null,
    val notes: List<InvoiceNote> = emptyList(),
    val typed: String = "",
)

/**
 * "Notas e boletos" on the device: barcodes/QR (ML Kit), PDF text (PdfBox) and on-device OCR
 * (ML Kit) → rows checked by their DVs. Nothing leaves the phone and no service is queried.
 */
class InvoiceViewModel(app: Application) : AndroidViewModel(app) {
    private val _state = MutableStateFlow(InvoiceState())
    val state: StateFlow<InvoiceState> = _state.asStateFlow()

    private val scanner by lazy {
        BarcodeScanning.getClient(BarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_ITF, Barcode.FORMAT_QR_CODE, Barcode.FORMAT_CODE_128).build())
    }
    private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

    /** Adds rows, skipping documents already in the table; returns how many were new. */
    private fun add(rows: List<InvoiceRow>): Int {
        var added = 0
        _state.update { s ->
            val seen = s.rows.map { it.docKey }.toMutableSet()
            val fresh = rows.filter { seen.add(it.docKey) }
            added = fresh.size
            s.copy(rows = s.rows + fresh)
        }
        return added
    }

    fun setTyped(v: String) = _state.update { it.copy(typed = v) }

    fun addTyped() {
        val lines = _state.value.typed.lines().map { it.trim() }.filter { it.isNotEmpty() }
        val notes = mutableListOf<InvoiceNote>(); val left = mutableListOf<String>(); val ok = mutableListOf<InvoiceRow>()
        val origin = getApplication<Application>().getString(R.string.ilyp_invoice_typed_origin)
        for (l in lines) when (val r = InvoiceReader.typed(l, origin)) {
            is InvoiceReader.Typed.Row -> ok += r.row
            is InvoiceReader.Typed.Bad -> {
                left += l
                notes += InvoiceNote(when (r.error) {
                    Boletos.Error.LENGTH -> R.string.ilyp_invoice_err_length
                    Boletos.Error.DV -> R.string.ilyp_invoice_err_dv
                    Boletos.Error.FORMAT -> R.string.ilyp_invoice_err_format
                }, if (l.length > 24) l.take(24) + "…" else l)
            }
        }
        if (add(ok) < ok.size) notes += InvoiceNote(R.string.ilyp_invoice_duplicate, error = false)
        _state.update { it.copy(notes = notes, typed = left.joinToString("\n")) }
    }

    /** One value read by Google's code scanner (camera); returns how many rows were new. */
    fun scanned(raw: String): Int {
        val origin = getApplication<Application>().getString(R.string.ilyp_invoice_camera_origin)
        return add(InvoiceReader.rows(Evidence(listOf(Code(raw, qr = raw.startsWith("http", true) || raw.contains('|')))), origin))
    }

    fun open(uris: List<Uri>) = viewModelScope.launch {
        val app = getApplication<Application>()
        val notes = mutableListOf<InvoiceNote>()
        for (uri in uris) {
            val up = ResultFiles.upload(app, uri)
            _state.update { it.copy(busy = up.name) }
            val isPdf = up.mime == "application/pdf" || up.name.endsWith(".pdf", true)
            val isImage = up.mime.startsWith("image/") || Regex("\\.(jpe?g|png|webp|gif|bmp)$", RegexOption.IGNORE_CASE).containsMatchIn(up.name)
            if (!isPdf && !isImage) { notes += InvoiceNote(R.string.ilyp_invoice_bad_file, up.name); continue }
            val rows = runCatching { withContext(Dispatchers.IO) { if (isPdf) readPdf(app, uri, up.name) else readImage(app, uri, up.name) } }.getOrNull()
            when {
                rows == null -> notes += InvoiceNote(R.string.ilyp_invoice_unreadable, up.name)
                rows.isEmpty() -> notes += InvoiceNote(R.string.ilyp_invoice_none_found, up.name, error = false)
                else -> add(rows)
            }
        }
        _state.update { it.copy(busy = null, notes = notes) }
    }

    private suspend fun barcodes(bmp: Bitmap): List<Code> = suspendCancellableCoroutine { cont ->
        scanner.process(InputImage.fromBitmap(bmp, 0))
            .addOnSuccessListener { list -> cont.resume(list.mapNotNull { b -> b.rawValue?.let { Code(it, qr = b.format == Barcode.FORMAT_QR_CODE) } }) }
            .addOnFailureListener { cont.resume(emptyList()) }
    }

    private suspend fun ocr(bmp: Bitmap): String = suspendCancellableCoroutine { cont ->
        recognizer.process(InputImage.fromBitmap(bmp, 0))
            .addOnSuccessListener { t -> cont.resume(t.textBlocks.joinToString("\n") { b -> b.lines.joinToString("\n") { it.text } }) }
            .addOnFailureListener { cont.resume("") }
    }

    private suspend fun readPdf(context: Context, uri: Uri, name: String): List<InvoiceRow> {
        val file = File(context.cacheDir, "invoice-in.pdf")
        context.contentResolver.openInputStream(uri)!!.use { input -> file.outputStream().use { input.copyTo(it) } }
        try {
            PDFBoxResourceLoader.init(context.applicationContext)
            val text = com.kyant.pdfcore.io.PdfLoad.load(file).use { doc -> PDFTextStripper().apply { sortByPosition = true; endPage = minOf(doc.numberOfPages, 20) }.getText(doc) }
            val codes = mutableListOf<Code>()
            val pages = mutableListOf<Bitmap>()
            ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
                PdfRenderer(fd).use { r ->
                    for (i in 0 until minOf(r.pageCount, 3)) r.openPage(i).use { p ->
                        val w = 1600; val h = (w.toFloat() * p.height / p.width).toInt().coerceAtLeast(1)
                        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }
                        p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
                        pages += bmp
                    }
                }
            }
            for (b in pages) codes += barcodes(b)
            var rows = InvoiceReader.rows(Evidence(codes, text), name)
            // scanned PDF (no text layer, nothing validated): OCR on the device
            if (rows.none { it.valid } && text.isBlank()) {
                val ocrText = pages.map { ocr(it) }.joinToString("\n")
                rows = InvoiceReader.rows(Evidence(codes, ocrText, ocr = true), name)
            }
            pages.forEach { it.recycle() }
            return rows
        } finally {
            file.delete()
        }
    }

    private suspend fun readImage(context: Context, uri: Uri, name: String): List<InvoiceRow> {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 2400) sample *= 2
        val bmp = context.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
            ?: error("decode")
        try {
            // photos: codes + on-device OCR (for the printed fields and codes the reader missed)
            return InvoiceReader.rows(Evidence(barcodes(bmp), ocr(bmp), ocr = true), name)
        } finally {
            bmp.recycle()
        }
    }

    fun edit(id: Long, col: Column, value: String) = _state.update { s ->
        s.copy(rows = s.rows.map { r -> if (r.id == id) r.copy(cells = r.cells + (col to com.iloveyoupdf.app.invoice.Cell(value, Source.MANUAL, Confidence.HIGH))) else r })
    }

    fun confirm(id: Long, col: Column) = _state.update { s ->
        s.copy(rows = s.rows.map { r -> val c = r.cells[col]; if (r.id == id && c != null) r.copy(cells = r.cells + (col to c.copy(confidence = Confidence.HIGH))) else r })
    }

    fun remove(id: Long) = _state.update { s -> s.copy(rows = s.rows.filterNot { it.id == id }) }
    fun clear() = _state.update { InvoiceState() }

    enum class Format(val ext: String, val mime: String) {
        XLSX("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), CSV("csv", "text/csv")
    }

    /** Writes the table to the app's results folder (for sharing/saving); never uploaded. */
    fun export(format: Format): File {
        val app = getApplication<Application>()
        val header = COLUMN_LABELS.map(app::getString) + app.getString(R.string.ilyp_invoice_col_origin)
        val sheet = InvoiceReader.sheet(_state.value.rows, header) { app.getString(if (it) R.string.ilyp_invoice_status_ok else R.string.ilyp_invoice_status_check) }
        val file = File(ResultFiles.resultsDir(app).apply { mkdirs() }, "notas-boletos-${com.iloveyoupdf.app.invoice.Days.iso(com.iloveyoupdf.app.invoice.Days.today())}.${format.ext}")
        if (format == Format.XLSX) file.writeBytes(InvoiceExport.xlsx(sheet)) else file.writeText(InvoiceExport.csv(sheet))
        return file
    }

    /** Saves the XLSX to Downloads/iloveyoupdf and lists it in "Meus PDFs". */
    fun save(): Boolean {
        val app = getApplication<Application>()
        val file = export(Format.XLSX)
        val uri = ResultFiles.saveToDownloads(app, file, Format.XLSX.mime) ?: return false
        HistoryRepository.record(app, uri, file.name, generated = true, sizeBytes = file.length())
        return true
    }

    companion object {
        val COLUMN_LABELS = listOf(
            R.string.ilyp_invoice_col_type, R.string.ilyp_invoice_col_issuer, R.string.ilyp_invoice_col_issuer_doc, R.string.ilyp_invoice_col_recipient_doc,
            R.string.ilyp_invoice_col_total, R.string.ilyp_invoice_col_date, R.string.ilyp_invoice_col_due_date, R.string.ilyp_invoice_col_number,
            R.string.ilyp_invoice_col_series, R.string.ilyp_invoice_col_model, R.string.ilyp_invoice_col_uf, R.string.ilyp_invoice_col_key,
            R.string.ilyp_invoice_col_line, R.string.ilyp_invoice_col_bank, R.string.ilyp_invoice_col_status,
        )
    }
}
