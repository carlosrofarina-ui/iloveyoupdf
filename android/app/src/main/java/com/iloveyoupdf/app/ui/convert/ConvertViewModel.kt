package com.iloveyoupdf.app.ui.convert

import com.iloveyoupdf.app.scan.PdfLogo
import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Rect
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.util.Base64
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.iloveyoupdf.app.convert.Convert
import com.iloveyoupdf.app.convert.ConvertSpec
import com.iloveyoupdf.app.convert.InKind
import com.iloveyoupdf.app.convert.OutKind
import com.iloveyoupdf.app.history.HistoryRepository
import com.iloveyoupdf.app.ui.ResultFiles
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.text.PDFTextStripper
import com.tom_roush.pdfbox.text.TextPosition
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

data class Picked(val uri: Uri, val name: String, val size: Long)

data class ConvertState(
    val files: List<Picked> = emptyList(),
    val pageCount: Int? = null,
    val pageRange: String = "",
    val dpi: String = "150",
    val quality: String = "0.8",
    val progress: Pair<Int, Int>? = null,
    val results: List<File> = emptyList(),
    val bundle: File? = null,
    val failed: List<String> = emptyList(),
    val error: ConvertError? = null,
)

enum class ConvertError { BAD_PAGES, FAILED, HEIC_NEEDS_ANDROID_9 }

/** HEIC/WebP → PDF/JPG/PNG and PDF → PNG/SVG on the device; nothing is uploaded. */
class ConvertViewModel(app: Application) : AndroidViewModel(app) {
    private val _state = MutableStateFlow(ConvertState())
    val state: StateFlow<ConvertState> = _state.asStateFlow()
    lateinit var toolId: String
    val spec: ConvertSpec get() = Convert.SPECS.getValue(toolId)

    fun setPageRange(v: String) = _state.update { it.copy(pageRange = v, error = null) }
    fun setDpi(v: String) = _state.update { it.copy(dpi = v) }
    fun setQuality(v: String) = _state.update { it.copy(quality = v) }
    fun remove(i: Int) = _state.update { s -> s.copy(files = s.files.filterIndexed { j, _ -> j != i }, pageCount = if (spec.pages) null else s.pageCount) }
    fun reset() = _state.update { ConvertState() }

    /** Pages chosen now (null = invalid or PDF not read yet). */
    fun pages(s: ConvertState = _state.value): List<Int>? = s.pageCount?.let { Convert.parsePages(s.pageRange, it) }

    fun add(uris: List<Uri>) = viewModelScope.launch {
        val app = getApplication<Application>()
        val picked = withContext(Dispatchers.IO) { uris.map { u -> describe(app, u) } }
        val files = if (spec.pages) picked.take(1) else (_state.value.files + picked).take(50)
        _state.update { it.copy(files = files, results = emptyList(), bundle = null, failed = emptyList(), error = null) }
        if (spec.pages && files.isNotEmpty()) {
            val count = withContext(Dispatchers.IO) { runCatching { withRenderer(files[0].uri) { it.pageCount } }.getOrNull() }
            _state.update { it.copy(pageCount = count, error = if (count == null) ConvertError.FAILED else null) }
        }
    }

    private fun describe(app: Application, uri: Uri): Picked {
        var name = uri.lastPathSegment?.substringAfterLast('/') ?: "file"
        var size = -1L
        app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) { c.getString(0)?.let { name = it }; if (!c.isNull(1)) size = c.getLong(1) }
        }
        return Picked(uri, name, size)
    }

    fun run() = viewModelScope.launch {
        val s = _state.value
        if (s.files.isEmpty()) return@launch
        if (spec.from == InKind.HEIC && Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            _state.update { it.copy(error = ConvertError.HEIC_NEEDS_ANDROID_9) }; return@launch
        }
        val chosen = if (spec.pages) pages(s) ?: run { _state.update { it.copy(error = ConvertError.BAD_PAGES) }; return@launch } else emptyList()
        val dir = File(ResultFiles.resultsDir(getApplication()), "convert").apply { deleteRecursively(); mkdirs() }
        val total = if (spec.pages) chosen.size else s.files.size
        _state.update { it.copy(progress = 0 to total, error = null) }
        val failed = mutableListOf<String>()
        val outs = withContext(Dispatchers.Default) {
            runCatching {
                if (spec.pages) renderPages(s.files[0], chosen, s.dpi.toIntOrNull() ?: 150, dir)
                else images(s.files, s.quality.toFloatOrNull() ?: 0.8f, dir, failed)
            }.getOrElse { emptyList<File>().also { failed += s.files.map { f -> f.name } } }
        }
        val bundle = if (outs.size > 1) withContext(Dispatchers.IO) { zip(outs, File(dir, "iloveyoupdf-$toolId.zip")) } else null
        _state.update { it.copy(progress = null, results = outs, bundle = bundle, failed = failed, error = if (outs.isEmpty()) ConvertError.FAILED else null) }
    }

    private fun tick(done: Int) = _state.update { s -> s.copy(progress = s.progress?.let { done to it.second }) }

    // ── images (HEIC / WebP) ──

    private fun decode(p: Picked): Bitmap {
        val cr = getApplication<Application>().contentResolver
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(cr, p.uri)) { d, info, _ ->
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val side = maxOf(info.size.width, info.size.height)
                // keep huge photos within memory: at most ~8k on the long side
                if (side > 8192) d.setTargetSampleSize(Math.ceil(side / 8192.0).toInt())
            }
        }
        return cr.openInputStream(p.uri)!!.use { BitmapFactory.decodeStream(it) } ?: error("decode")
    }

    private fun images(files: List<Picked>, quality: Float, dir: File, failed: MutableList<String>): List<File> {
        val outs = mutableListOf<File>()
        val pdf = if (spec.to == OutKind.PDF) PdfDocument() else null
        var pageNo = 0
        files.forEachIndexed { i, p ->
            tick(i)
            runCatching {
                val bmp = decode(p)
                try {
                    when (spec.to) {
                        OutKind.PDF -> {
                            val k = minOf(1f, 14400f / maxOf(bmp.width, bmp.height))
                            val w = maxOf(1, (bmp.width * k).toInt()); val h = maxOf(1, (bmp.height * k).toInt())
                            val page = PdfLogo.startPage(pdf!!, PdfDocument.PageInfo.Builder(w, h, ++pageNo).create())
                            page.canvas.drawBitmap(bmp, null, Rect(0, 0, w, h), null)
                            pdf.finishPage(page)
                        }
                        OutKind.JPG -> outs += write(dir, Convert.outName(p.name, "jpg")) { out ->
                            // JPEG has no alpha: flatten over white
                            val flat = Bitmap.createBitmap(bmp.width, bmp.height, Bitmap.Config.ARGB_8888)
                            Canvas(flat).apply { drawColor(Color.WHITE); drawBitmap(bmp, 0f, 0f, null) }
                            flat.compress(Bitmap.CompressFormat.JPEG, (quality * 100).toInt(), out)
                            flat.recycle()
                        }
                        else -> outs += write(dir, Convert.outName(p.name, "png")) { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
                    }
                } finally { bmp.recycle() }
            }.onFailure { failed += p.name }
        }
        tick(files.size)
        if (pdf != null) {
            if (pageNo > 0) {
                val name = if (files.size == 1) Convert.outName(files[0].name, "pdf") else "iloveyoupdf-${toolId.removeSuffix("-to-pdf")}.pdf"
                outs += write(dir, name) { pdf.writeTo(it) }
            }
            pdf.close()
        }
        return outs
    }

    // ── PDF pages (PNG / SVG) ──

    private fun <T> withRenderer(uri: Uri, block: (PdfRenderer) -> T): T {
        val fd = getApplication<Application>().contentResolver.openFileDescriptor(uri, "r") ?: error("open")
        return fd.use { PdfRenderer(it).use(block) }
    }

    private fun render(r: PdfRenderer, n: Int, dpi: Int): Triple<Bitmap, Float, Float> = r.openPage(n - 1).use { p ->
        val w = p.width.toFloat(); val h = p.height.toFloat()
        val k = Convert.renderScale(w, h, dpi)
        val bmp = Bitmap.createBitmap(maxOf(1, (w * k).toInt()), maxOf(1, (h * k).toInt()), Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }
        p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
        Triple(bmp, w, h)
    }

    private fun renderPages(p: Picked, pages: List<Int>, dpi: Int, dir: File): List<File> {
        val texts = if (spec.to == OutKind.SVG) textRuns(p, pages) else emptyMap()
        return withRenderer(p.uri) { r ->
            pages.mapIndexed { i, n ->
                tick(i)
                val (bmp, w, h) = render(r, n, if (spec.to == OutKind.SVG) 144 else dpi)
                try {
                    if (spec.to == OutKind.PNG) write(dir, Convert.outName(p.name, "png", n)) { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
                    else {
                        val png = ByteArrayOutputStream().also { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
                        val svg = Convert.pageSvg(w, h, "data:image/png;base64," + Base64.encodeToString(png, Base64.NO_WRAP), texts[n].orEmpty())
                        File(dir, Convert.outName(p.name, "svg", n)).apply { writeText(svg) }
                    }
                } finally { bmp.recycle() }
            }.also { tick(pages.size) }
        }
    }

    /** Text runs per page with PdfBox (top-left origin, like the rendered page). */
    private fun textRuns(p: Picked, pages: List<Int>): Map<Int, List<Convert.TextRun>> = runCatching {
        val app = getApplication<Application>()
        PDFBoxResourceLoader.init(app.applicationContext)
        val tmp = File(app.cacheDir, "convert-in.pdf")
        app.contentResolver.openInputStream(p.uri)!!.use { input -> tmp.outputStream().use { input.copyTo(it) } }
        try {
            com.kyant.pdfcore.io.PdfLoad.load(tmp).use { doc ->
                pages.associateWith { n ->
                    val runs = mutableListOf<Convert.TextRun>()
                    object : PDFTextStripper() {
                        override fun writeString(text: String, positions: MutableList<TextPosition>) {
                            val a = positions.firstOrNull() ?: return
                            val b = positions.last()
                            runs += Convert.TextRun(text, a.xDirAdj, a.yDirAdj, a.fontSizeInPt.takeIf { it > 0f } ?: a.heightDir, b.xDirAdj + b.widthDirAdj - a.xDirAdj)
                        }
                    }.apply { startPage = n; endPage = n; sortByPosition = true }.getText(doc)
                    runs
                }
            }
        } finally { tmp.delete() }
    }.getOrDefault(emptyMap())

    private fun write(dir: File, name: String, body: (java.io.OutputStream) -> Unit): File =
        File(dir, name).apply { outputStream().use(body) }

    private fun zip(files: List<File>, out: File): File {
        ZipOutputStream(out.outputStream()).use { z -> for (f in files) { z.putNextEntry(ZipEntry(f.name)); f.inputStream().use { it.copyTo(z) }; z.closeEntry() } }
        return out
    }

    fun mime(): String = if (_state.value.bundle != null) "application/zip" else spec.to.mime

    /** Saves the result (ZIP when there are several) to Downloads/iloveyoupdf and lists it in "Meus PDFs". */
    fun save(): Boolean {
        val app = getApplication<Application>()
        val s = _state.value
        val file = s.bundle ?: s.results.firstOrNull() ?: return false
        val uri = ResultFiles.saveToDownloads(app, file, mime()) ?: return false
        HistoryRepository.record(app, uri, file.name, generated = true, sizeBytes = file.length())
        return true
    }
}
