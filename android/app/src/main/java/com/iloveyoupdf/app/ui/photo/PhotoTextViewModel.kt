package com.iloveyoupdf.app.ui.photo

import android.app.Application
import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.chethan616.clearpdf.data.repository.PdfServiceLocator
import com.iloveyoupdf.app.api.ApiError
import com.iloveyoupdf.app.api.ApiResult
import com.iloveyoupdf.app.api.ApiSettings
import com.iloveyoupdf.app.api.UploadFile
import com.iloveyoupdf.app.photo.OcrText
import com.iloveyoupdf.app.photo.TranslateApi
import com.iloveyoupdf.app.photo.TranslateOutcome
import com.iloveyoupdf.app.scan.ScanImageProcessor
import com.iloveyoupdf.app.tools.OcrLanguages
import com.iloveyoupdf.app.tools.ToolCatalog
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale

enum class PhotoMode { WORD, TRANSLATE }

enum class PhotoStep { READING, OCR, CONVERTING, TRANSLATING }

data class PhotoImage(val uri: Uri?, val thumb: ImageBitmap)

data class PhotoTextState(
    val images: List<PhotoImage> = emptyList(),
    val mode: PhotoMode = PhotoMode.WORD,
    val ocrLanguage: String = OcrLanguages.DEFAULT,
    val target: String = "en",
    val step: PhotoStep? = null,
    val wordFile: File? = null,
    val recognized: String? = null,
    val translated: String? = null,
    val comingSoon: Boolean = false,
    val error: ApiError? = null,
)

class PhotoTextViewModel(app: Application) : AndroidViewModel(app) {
    private val _state = MutableStateFlow(
        PhotoTextState(
            ocrLanguage = OcrLanguages.forLocale(Locale.getDefault()),
            target = if (Locale.getDefault().language == "en") "pt" else "en",
        )
    )
    val state: StateFlow<PhotoTextState> = _state

    /** One client for the screen, so Cancel stops the call in flight. */
    private val client by lazy { ApiSettings.client(app) }

    fun add(uris: List<Uri>) = viewModelScope.launch {
        val added = withContext(Dispatchers.IO) {
            uris.mapNotNull { u -> ScanImageProcessor.decode(getApplication(), u, 480)?.let { PhotoImage(u, it.asImageBitmap()) } }
        }
        _state.update { it.copy(images = it.images + added, wordFile = null, recognized = null, translated = null, comingSoon = false, error = null) }
    }

    fun remove(i: Int) = _state.update { s -> s.copy(images = s.images.filterIndexed { j, _ -> j != i }) }
    fun mode(m: PhotoMode) = _state.update { it.copy(mode = m, error = null) }
    fun ocrLanguage(code: String) = _state.update { it.copy(ocrLanguage = code) }
    fun target(tag: String) = _state.update { it.copy(target = tag, translated = null, comingSoon = false) }

    private suspend fun fullImages(): List<Bitmap> = withContext(Dispatchers.IO) {
        _state.value.images.mapNotNull { img -> img.uri?.let { ScanImageProcessor.decode(getApplication(), it, 2400) } }
    }

    fun run() {
        val s = _state.value
        if (s.images.isEmpty() || s.step != null) return
        viewModelScope.launch {
            _state.update { it.copy(step = PhotoStep.READING, error = null, wordFile = null, translated = null, comingSoon = false) }
            if (s.mode == PhotoMode.WORD) toWord(s) else translate(s)
        }
    }

    /** Photos → PDF → server OCR (chosen language) → server PDF to Word. */
    private suspend fun toWord(s: PhotoTextState) {
        val app = getApplication<Application>()
        val dir = File(app.cacheDir, "photo-word").apply { deleteRecursively(); mkdirs() }
        val pdf = File(dir, "fotos.pdf")
        withContext(Dispatchers.IO) { writePdf(app, fullImages(), pdf) }
        _state.update { it.copy(step = PhotoStep.OCR) }
        val ocr = withContext(Dispatchers.IO) {
            client.run(ToolCatalog.byId("ocr-pdf")!!, listOf(upload(pdf)), mapOf("languages" to s.ocrLanguage), File(dir, "ocr"))
        }
        if (ocr !is ApiResult.Success) return fail((ocr as ApiResult.Failure).error)
        _state.update { it.copy(step = PhotoStep.CONVERTING) }
        val word = withContext(Dispatchers.IO) {
            client.run(ToolCatalog.byId("pdf-to-word")!!, listOf(upload(ocr.file)), emptyMap(), File(dir, "word"))
        }
        if (word !is ApiResult.Success) return fail((word as ApiResult.Failure).error)
        _state.update { it.copy(step = null, wordFile = word.file) }
    }

    /** On-device OCR → POST /api/tools/translate ("coming soon" while the server lacks it). */
    private suspend fun translate(s: PhotoTextState) {
        val app = getApplication<Application>()
        _state.update { it.copy(step = PhotoStep.OCR) }
        val text = runCatching {
            withContext(Dispatchers.Default) {
                fullImages().map { bmp -> OcrText.lines(PdfServiceLocator.ocrService.recognize(app, bmp).words) }
                    .joinToString("\n\n")
            }
        }.getOrNull()?.trim()
        if (text.isNullOrBlank()) return fail(ApiError.BAD_REQUEST)
        _state.update { it.copy(step = PhotoStep.TRANSLATING, recognized = text) }
        val out = withContext(Dispatchers.IO) {
            TranslateApi.translate(client, text, s.target, File(app.cacheDir, "translate"))
        }
        _state.update {
            when (out) {
                is TranslateOutcome.Translated -> it.copy(step = null, translated = out.text)
                TranslateOutcome.ComingSoon -> it.copy(step = null, comingSoon = true)
                is TranslateOutcome.Failed -> it.copy(step = null, error = out.error)
            }
        }
    }

    private fun fail(e: ApiError) = _state.update { it.copy(step = null, error = e) }

    fun cancel() {
        client.cancel()
        _state.update { it.copy(step = null) }
    }

    companion object {
        private fun upload(f: File) = UploadFile(f.name, "application/pdf", f.length()) { f.inputStream() }

        /** Plain photos-to-PDF (no watermark: the text goes on to OCR and Word). */
        fun writePdf(app: Application, images: List<Bitmap>, out: File) {
            PDFBoxResourceLoader.init(app)
            PDDocument().use { doc ->
                for (bmp in images) {
                    val scale = minOf(1f, 842f / maxOf(bmp.width, bmp.height))
                    val w = bmp.width * scale; val h = bmp.height * scale
                    val page = PDPage(PDRectangle(w, h)); doc.addPage(page)
                    val img = JPEGFactory.createFromImage(doc, bmp, 0.9f)
                    PDPageContentStream(doc, page).use { it.drawImage(img, 0f, 0f, w, h) }
                }
                doc.save(out)
            }
        }
    }
}
