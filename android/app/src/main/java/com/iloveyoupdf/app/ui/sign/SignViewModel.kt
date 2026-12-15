package com.iloveyoupdf.app.ui.sign

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.iloveyoupdf.app.sign.Handle
import com.iloveyoupdf.app.sign.NormRect
import com.iloveyoupdf.app.sign.PdfPageBox
import com.iloveyoupdf.app.sign.PdfSigner
import com.iloveyoupdf.app.sign.Placement
import com.iloveyoupdf.app.sign.SignGeometry
import com.iloveyoupdf.app.signvault.SignatureVaults
import com.iloveyoupdf.app.ui.ResultFiles
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.atomic.AtomicLong

/** A signature from the encrypted vault ([com.iloveyoupdf.app.signvault.SignatureVault]). */
data class SavedSignature(val id: String, val name: String, val bitmap: Bitmap) {
    val image: ImageBitmap by lazy { bitmap.asImageBitmap() }
    val aspect get() = bitmap.width.toFloat() / bitmap.height
}

data class PlacedSignature(val id: Long, val page: Int, val signature: SavedSignature, val box: NormRect)

data class SignState(
    val fileName: String? = null,
    val pages: List<PdfPageBox> = emptyList(),
    val rendered: Map<Int, ImageBitmap> = emptyMap(),
    val signatures: List<SavedSignature> = emptyList(),
    val selectedSignature: SavedSignature? = null,
    val placements: List<PlacedSignature> = emptyList(),
    val selectedId: Long? = null,
    val busy: Boolean = false,
    val result: File? = null,
    val error: Boolean = false,
) {
    /** The vault keeps at most three signatures / initials. */
    val vaultFull: Boolean get() = signatures.size >= com.iloveyoupdf.app.signvault.SignatureVault.MAX
}

class SignViewModel(app: Application) : AndroidViewModel(app) {
    private val ids = AtomicLong(1)
    private val _state = MutableStateFlow(SignState())
    val state: StateFlow<SignState> = _state
    private var pdf: File? = null

    init { loadSignatures() }

    private fun loadSignatures() = viewModelScope.launch {
        val list = withContext(Dispatchers.IO) { readVault(getApplication()) }
        _state.update { it.copy(signatures = list, selectedSignature = it.selectedSignature ?: list.firstOrNull()) }
    }

    /** A PDF, or an image that becomes a one-page PDF. */
    fun open(uri: Uri) = viewModelScope.launch {
        _state.update { it.copy(busy = true, error = false, result = null) }
        val app = getApplication<Application>()
        val ok = withContext(Dispatchers.IO) {
            runCatching {
                val up = ResultFiles.upload(app, uri)
                val dir = File(app.cacheDir, "sign").apply { deleteRecursively(); mkdirs() }
                val file = File(dir, "input.pdf")
                if (up.mime.startsWith("image/")) {
                    val bmp = app.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it) }
                    PdfSigner.imageToPdf(app, bmp, file)
                } else {
                    PdfSigner.copy(app.contentResolver.openInputStream(uri)!!, file)
                }
                pdf = file
                up.name to PdfSigner(app).pageBoxes(file)
            }.getOrNull()
        }
        _state.update {
            if (ok == null) it.copy(busy = false, error = true)
            else it.copy(busy = false, fileName = ok.first, pages = ok.second, rendered = emptyMap(), placements = emptyList(), selectedId = null)
        }
    }

    /** Renders page [index] for display (once). */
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

    fun selectSignature(s: SavedSignature) = _state.update { it.copy(selectedSignature = s) }

    fun saveSignature(bitmap: Bitmap, name: String) = viewModelScope.launch {
        val app = getApplication<Application>()
        val entry = withContext(Dispatchers.IO) {
            runCatching { SignatureVaults.get(app).save(name, SignatureVaults.png(bitmap)) }.getOrNull()
        } ?: return@launch
        val saved = SavedSignature(entry.id, entry.name, bitmap)
        _state.update { it.copy(signatures = listOf(saved) + it.signatures, selectedSignature = saved) }
    }

    fun renameSignature(s: SavedSignature, name: String) = viewModelScope.launch {
        val entry = withContext(Dispatchers.IO) { SignatureVaults.get(getApplication()).rename(s.id, name) } ?: return@launch
        val renamed = s.copy(name = entry.name)
        _state.update { st ->
            st.copy(
                signatures = st.signatures.map { if (it.id == s.id) renamed else it },
                selectedSignature = if (st.selectedSignature?.id == s.id) renamed else st.selectedSignature,
                placements = st.placements.map { if (it.signature.id == s.id) it.copy(signature = renamed) else it },
            )
        }
    }

    fun deleteSignature(s: SavedSignature) = viewModelScope.launch {
        withContext(Dispatchers.IO) { SignatureVaults.get(getApplication()).delete(s.id) }
        _state.update { st ->
            val left = st.signatures.filterNot { it.id == s.id }
            st.copy(
                signatures = left,
                selectedSignature = if (st.selectedSignature?.id == s.id) left.firstOrNull() else st.selectedSignature,
                placements = st.placements.filterNot { it.signature.id == s.id },
            )
        }
    }

    /** Places the selected signature centred on ([nx], [ny]) of page [page]. */
    fun place(page: Int, nx: Float, ny: Float) = _state.update { s ->
        val sig = s.selectedSignature ?: return@update s
        val (sw, sh) = s.pages[page].shownSize
        val box = defaultBox(sig.aspect, sw / sh, nx, ny)
        val p = PlacedSignature(ids.getAndIncrement(), page, sig, box)
        s.copy(placements = s.placements + p, selectedId = p.id, result = null)
    }

    fun select(id: Long?) = _state.update { it.copy(selectedId = id) }

    fun move(id: Long, dx: Float, dy: Float) = edit(id) { SignGeometry.move(it.box, dx, dy) }

    fun resize(id: Long, handle: Handle, dx: Float, dy: Float) = edit(id) {
        val (sw, sh) = _state.value.pages[it.page].shownSize
        SignGeometry.resize(it.box, handle, dx, dy, sw / sh)
    }

    private fun edit(id: Long, f: (PlacedSignature) -> NormRect) = _state.update { s ->
        s.copy(placements = s.placements.map { if (it.id == id) it.copy(box = f(it)) else it }, result = null)
    }

    fun delete(id: Long) = _state.update { s -> s.copy(placements = s.placements.filterNot { it.id == id }, selectedId = null, result = null) }

    /** Copies a placed signature to the same spot on every other page. */
    fun applyToAllPages(id: Long) = _state.update { s ->
        val src = s.placements.firstOrNull { it.id == id } ?: return@update s
        val copies = s.pages.indices.filter { it != src.page }.map { page ->
            src.copy(id = ids.getAndIncrement(), page = page, box = SignGeometry.move(src.box, 0f, 0f))
        }
        s.copy(placements = s.placements + copies, result = null)
    }

    fun export() {
        val file = pdf ?: return
        val s = _state.value
        if (s.placements.isEmpty() || s.busy) return
        viewModelScope.launch {
            _state.update { it.copy(busy = true, error = false) }
            val app = getApplication<Application>()
            val out = withContext(Dispatchers.IO) {
                runCatching {
                    val dest = File(ResultFiles.resultsDir(app).apply { mkdirs() }, SignGeometry.signedName(s.fileName))
                    dest.outputStream().use { o ->
                        PdfSigner(app).sign(file, s.placements.map { Placement(it.page, it.signature.bitmap, it.box) }, o)
                    }
                    dest
                }.getOrNull()
            }
            _state.update { it.copy(busy = false, result = out, error = out == null) }
        }
    }

    companion object {
        /** Every saved signature, decrypted; the old clear-text PNGs move into the vault first. */
        fun readVault(app: Application): List<SavedSignature> = runCatching {
            SignatureVaults.migrateLegacy(app)
            val vault = SignatureVaults.get(app)
            vault.list().mapNotNull { e -> vault.image(e.id)?.let(SignatureVaults::bitmap)?.let { SavedSignature(e.id, e.name, it) } }
        }.getOrDefault(emptyList())

        /** A signature 30% of the page wide, its own shape, centred on the tap and kept on the page. */
        fun defaultBox(sigAspect: Float, pageAspect: Float, nx: Float, ny: Float): NormRect {
            val w = 0.3f
            val h = w * pageAspect / sigAspect
            return SignGeometry.move(NormRect(nx - w / 2, ny - h / 2, w, h), 0f, 0f)
        }
    }
}
