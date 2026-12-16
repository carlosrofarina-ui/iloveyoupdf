package com.iloveyoupdf.app.ui.forms

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.iloveyoupdf.app.forms.Box
import com.iloveyoupdf.app.forms.FormInfo
import com.iloveyoupdf.app.forms.FormKind
import com.iloveyoupdf.app.forms.FormSignatures
import com.iloveyoupdf.app.forms.NewField
import com.iloveyoupdf.app.forms.PdfForms
import com.iloveyoupdf.app.ui.ResultFiles
import com.tom_roush.pdfbox.pdmodel.PDDocument
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.atomic.AtomicLong

enum class FormsTab { FILL, CREATE }
enum class FormsError { OPEN, MISSING, NOTHING, FAILED }

data class FormsState(
    val fileName: String? = null,
    /** displayed page sizes in points (width, height) */
    val pages: List<Pair<Float, Float>> = emptyList(),
    val rendered: Map<Int, ImageBitmap> = emptyMap(),
    val page: Int = 0,
    val tab: FormsTab = FormsTab.FILL,
    val fields: List<FormInfo> = emptyList(),
    val values: Map<String, String> = emptyMap(),
    val missing: List<String> = emptyList(),
    val flatten: Boolean = false,
    val drawn: List<NewField> = emptyList(),
    val selectedId: Long? = null,
    /** kind placed by a tap in the Create tab; null = select/move */
    val kind: FormKind? = FormKind.TEXT,
    val busy: Boolean = false,
    val result: File? = null,
    val error: FormsError? = null,
    /** Fill: signature field name → saved signature id (drawn in the field). */
    val fillSignatures: Map<String, String> = emptyMap(),
    /** Create: new signature field id → saved signature id. */
    val newSignatures: Map<Long, String> = emptyMap(),
) {
    fun valueOf(f: FormInfo) = values[f.name] ?: f.value
    val selected get() = drawn.firstOrNull { it.id == selectedId }
}

class FormsViewModel(app: Application) : AndroidViewModel(app) {
    private val ids = AtomicLong(1)
    private val _state = MutableStateFlow(FormsState())
    val state: StateFlow<FormsState> = _state
    private var pdf: File? = null

    /** Signatures from the encrypted vault (shared with "Assinar PDF"), loaded once. */
    private val _saved = MutableStateFlow<List<com.iloveyoupdf.app.ui.sign.SavedSignature>>(emptyList())
    val saved: StateFlow<List<com.iloveyoupdf.app.ui.sign.SavedSignature>> = _saved

    init {
        viewModelScope.launch { _saved.value = withContext(Dispatchers.IO) { com.iloveyoupdf.app.ui.sign.SignViewModel.readVault(getApplication()) } }
    }

    fun chooseFillSignature(field: String, id: String?) = _state.update {
        it.copy(fillSignatures = if (id == null) it.fillSignatures - field else it.fillSignatures + (field to id), result = null)
    }

    fun chooseNewSignature(fieldId: Long, id: String?) = _state.update {
        it.copy(newSignatures = if (id == null) it.newSignatures - fieldId else it.newSignatures + (fieldId to id), result = null)
    }

    fun open(uri: Uri) = viewModelScope.launch {
        _state.update { it.copy(busy = true, error = null, result = null) }
        val app = getApplication<Application>()
        val ok = withContext(Dispatchers.IO) {
            runCatching {
                com.kyant.pdfcore.internal.PdfBox.ensureInitialized(app)
                val up = ResultFiles.upload(app, uri)
                val dir = File(app.cacheDir, "forms").apply { deleteRecursively(); mkdirs() }
                val file = File(dir, "input.pdf")
                app.contentResolver.openInputStream(uri)!!.use { i -> file.outputStream().use { i.copyTo(it) } }
                load(file, up.name)
            }.getOrNull()
        }
        _state.update { if (ok == null) it.copy(busy = false, error = FormsError.OPEN) else ok.copy(busy = false) }
    }

    /** Reads pages and fields of [file] into a fresh state. Blocking. */
    private fun load(file: File, name: String, tab: FormsTab = FormsTab.FILL): FormsState {
        val (pages, fields) = com.kyant.pdfcore.io.PdfLoad.load(file).use { doc ->
            doc.pages.map { p ->
                val b = p.cropBox ?: p.mediaBox
                if (p.rotation % 180 == 0) b.width to b.height else b.height to b.width
            } to PdfForms.read(doc)
        }
        pdf = file
        return FormsState(fileName = name, pages = pages, fields = fields, tab = tab)
    }

    fun render(index: Int) {
        val file = pdf ?: return
        if (_state.value.rendered.containsKey(index)) return
        viewModelScope.launch {
            val img = withContext(Dispatchers.IO) {
                runCatching {
                    ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
                        PdfRenderer(fd).use { r ->
                            r.openPage(index).use { p ->
                                val w = 1080
                                val h = (w.toFloat() * p.height / p.width).toInt().coerceAtLeast(1)
                                val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }
                                // form widgets are drawn by the app on top, not by the renderer
                                p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                                bmp.asImageBitmap()
                            }
                        }
                    }
                }.getOrNull()
            }
            if (img != null) _state.update { it.copy(rendered = it.rendered + (index to img)) }
        }
    }

    fun goTo(page: Int) = _state.update { it.copy(page = page.coerceIn(0, (it.pages.size - 1).coerceAtLeast(0))) }
    fun setTab(tab: FormsTab) = _state.update { it.copy(tab = tab, error = null, result = null, selectedId = null) }

    // ---- fill ----
    fun setValue(name: String, v: String) = _state.update { it.copy(values = it.values + (name to v), missing = it.missing - name, result = null) }
    fun setFlatten(on: Boolean) = _state.update { it.copy(flatten = on, result = null) }

    // ---- create ----
    fun setKind(kind: FormKind?) = _state.update { it.copy(kind = kind) }
    fun select(id: Long?) = _state.update { it.copy(selectedId = id) }

    /** Tap on page [page] at ([nx], [ny]) with a kind chosen: drops a field of the default size there. */
    fun place(page: Int, nx: Float, ny: Float) = _state.update { s ->
        val kind = s.kind ?: return@update s.copy(selectedId = null)
        val (pw, ph) = s.pages[page]
        val (dw, dh) = DEFAULT_SIZE.getValue(kind)
        val w = dw / pw; val h = dh / ph
        val box = Box((nx - w / 2).coerceIn(0f, 1f - w), (ny - h / 2).coerceIn(0f, 1f - h), w, h)
        val taken = s.fields.map { it.name } + s.drawn.map { it.name }
        val prev = s.selected?.takeIf { it.kind == FormKind.RADIO && kind == FormKind.RADIO }
        val id = ids.getAndIncrement()
        val nf = if (prev != null) {
            NewField(id, page, kind, box, prev.name, option = (s.drawn.count { it.kind == FormKind.RADIO && it.name == prev.name } + 1).toString())
        } else {
            NewField(id, page, kind, box, PdfForms.uniqueName(kind.name.lowercase(), taken),
                options = if (kind == FormKind.DROPDOWN) listOf("1", "2", "3") else emptyList(), option = if (kind == FormKind.RADIO) "1" else "")
        }
        s.copy(drawn = s.drawn + nf, selectedId = id, result = null)
    }

    fun edit(id: Long, f: (NewField) -> NewField) = _state.update { s -> s.copy(drawn = s.drawn.map { if (it.id == id) f(it) else it }, result = null) }

    fun move(id: Long, dx: Float, dy: Float) = edit(id) { f ->
        f.copy(box = f.box.copy(x = (f.box.x + dx).coerceIn(0f, 1f - f.box.w), y = (f.box.y + dy).coerceIn(0f, 1f - f.box.h)))
    }

    fun resize(id: Long, dx: Float, dy: Float) = edit(id) { f ->
        f.copy(box = f.box.copy(w = (f.box.w + dx).coerceIn(0.015f, 1f - f.box.x), h = (f.box.h + dy).coerceIn(0.012f, 1f - f.box.y)))
    }

    fun delete(id: Long) = _state.update { s -> s.copy(drawn = s.drawn.filterNot { it.id == id }, selectedId = null, result = null) }

    // ---- output ----
    fun generate() {
        val file = pdf ?: return
        val s = _state.value
        if (s.busy) return
        if (s.tab == FormsTab.FILL) {
            val miss = PdfForms.missingRequired(s.fields, s.values)
            if (miss.isNotEmpty()) {
                val page = s.fields.firstOrNull { it.name == miss[0] }?.widgets?.firstOrNull()?.page ?: s.page
                _state.update { it.copy(missing = miss, error = FormsError.MISSING, page = page) }
                return
            }
        } else if (s.drawn.isEmpty()) {
            _state.update { it.copy(error = FormsError.NOTHING) }; return
        }
        viewModelScope.launch {
            _state.update { it.copy(busy = true, error = null) }
            val app = getApplication<Application>()
            val out = withContext(Dispatchers.IO) {
                runCatching {
                    val name = s.fileName ?: "documento.pdf"
                    val dest = File(ResultFiles.resultsDir(app).apply { mkdirs() }, if (s.tab == FormsTab.FILL) PdfForms.filledName(name) else PdfForms.formName(name))
                    dest.outputStream().use { o ->
                        val byId = _saved.value.associate { it.id to it.bitmap }
                        if (s.tab == FormsTab.FILL) {
                            FormSignatures.fill(file, s.values, s.flatten, s.fillSignatures.mapNotNull { (k, v) -> byId[v]?.let { k to it } }.toMap(), o)
                        } else {
                            FormSignatures.create(file, s.drawn, s.newSignatures.mapNotNull { (k, v) -> byId[v]?.let { k to it } }.toMap(), o)
                        }
                    }
                    dest
                }.getOrNull()
            }
            _state.update { it.copy(busy = false, result = out, error = if (out == null) FormsError.FAILED else null) }
        }
    }

    /** Opens the form just created in the Fill tab, to try it. */
    fun fillCreated() {
        val r = _state.value.result ?: return
        viewModelScope.launch {
            val app = getApplication<Application>()
            val next = withContext(Dispatchers.IO) {
                runCatching {
                    val f = File(File(app.cacheDir, "forms").apply { mkdirs() }, "created.pdf")
                    r.copyTo(f, overwrite = true)
                    load(f, r.name)
                }.getOrNull()
            }
            if (next != null) _state.value = next
        }
    }

    companion object {
        /** Default size of a placed field, in points (w, h); same as the site. */
        val DEFAULT_SIZE = mapOf(
            FormKind.TEXT to (180f to 22f), FormKind.CHECKBOX to (16f to 16f), FormKind.RADIO to (16f to 16f),
            FormKind.DROPDOWN to (140f to 22f), FormKind.LIST to (140f to 60f), FormKind.DATE to (100f to 22f), FormKind.SIGNATURE to (180f to 50f),
        )
    }
}
