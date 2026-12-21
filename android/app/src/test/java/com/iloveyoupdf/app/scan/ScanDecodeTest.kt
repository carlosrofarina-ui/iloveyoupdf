package com.iloveyoupdf.app.scan

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import androidx.test.core.app.ApplicationProvider
import com.kyant.pdfcore.image.ImageProcessor
import com.kyant.pdfcore.raster.PdfRasterizer
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.util.Date

/**
 * The scanner's input path on real decoders (NATIVE graphics, like a device): camera images
 * (file:// in the app's cache, as ML Kit returns them), gallery images (content://media/…),
 * EXIF rotation, big photos, unreadable files; and the export to the watermarked PDF.
 *
 * Regression (v0.9.1): decode() treated the null that BitmapFactory returns for a bounds-only
 * decode as "unreadable", so every image failed with "Não foi possível abrir ou gerar as imagens".
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class ScanDecodeTest {
    private val context get() = ApplicationProvider.getApplicationContext<Context>()

    private fun jpeg(w: Int, h: Int, name: String = "p${w}x$h.jpg", dir: File = File(context.cacheDir, "mlkit_docscan_ui_client")): File {
        dir.mkdirs()
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }
        return File(dir, name).also { f -> f.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 85, it) } }
    }

    @Test fun cameraFileUriDecodes() {
        val bmp = ScanImageProcessor.decode(context, Uri.fromFile(jpeg(800, 600)), 1200)
        assertNotNull("camera image (file:// in cache) must decode", bmp)
        assertEquals(800, bmp!!.width)
        assertEquals(600, bmp.height)
    }

    @Test fun galleryContentUriDecodes() {
        val file = jpeg(640, 480, dir = context.filesDir)
        val uri = Uri.parse("content://media/external/images/media/42")
        shadowOf(context.contentResolver).registerInputStreamSupplier(uri) { file.inputStream() }
        val bmp = ScanImageProcessor.decode(context, uri, 1200)
        assertNotNull("gallery image (content://media) must decode", bmp)
        assertEquals(640, bmp!!.width)
    }

    @Test fun exifRotationIsApplied() {
        val file = jpeg(800, 400, "rot.jpg")
        ExifInterface(file.absolutePath).apply {
            setAttribute(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_ROTATE_90.toString()); saveAttributes()
        }
        val bmp = ScanImageProcessor.decode(context, Uri.fromFile(file), 1200)!!
        assertEquals(400, bmp.width)
        assertEquals(800, bmp.height)
    }

    @Test fun bigPhotoIsDownsampled() {
        val bmp = ScanImageProcessor.decode(context, Uri.fromFile(jpeg(4000, 3000)), 1200)!!
        assertTrue("downsampled: ${bmp.width}", bmp.width in 1200 until 2400)
    }

    @Test fun notAnImageSaysFormat() {
        val f = File(context.cacheDir, "x.heic").apply { writeBytes(ByteArray(64) { it.toByte() }) }
        try { ScanImageProcessor.decodeOrThrow(context, Uri.fromFile(f)); fail() } catch (e: ScanFailure) {
            assertEquals(ScanFailure.Kind.FORMAT, e.kind)
        }
    }

    @Test fun missingFileSaysRead() {
        val e = runCatching { ScanImageProcessor.decodeOrThrow(context, Uri.fromFile(File(context.cacheDir, "gone.jpg"))) }.exceptionOrNull()!!
        assertEquals(ScanFailure.Kind.READ, ScanFailure.kindOf(e))
    }

    @Test fun kindOfMapsMemoryAndStorage() {
        assertEquals(ScanFailure.Kind.MEMORY, ScanFailure.kindOf(OutOfMemoryError()))
        assertEquals(ScanFailure.Kind.MEMORY, ScanFailure.kindOf(RuntimeException(OutOfMemoryError())))
        assertEquals(ScanFailure.Kind.STORAGE, ScanFailure.kindOf(java.io.IOException("write failed: ENOSPC")))
        assertEquals(ScanFailure.Kind.OTHER, ScanFailure.kindOf(IllegalStateException("x")))
    }

    /** Camera → decode → export: PDF named iloveyoupdf.org-…, watermark on every page; OCR failing degrades. */
    @Test fun exportFromCameraImagesWithFailingOcrAndNoPdfboxTmp() {
        PDFBoxResourceLoader.init(context)
        File(context.cacheDir, "pdfbox-tmp").deleteRecursively()
        val uris = listOf(Uri.fromFile(jpeg(900, 1200, "a.jpg")), Uri.fromFile(jpeg(1200, 900, "b.jpg")))
        val out = File(context.filesDir, "scans")
        val files = ScanExporter(context, out).export(
            uris.map { u -> { ScanImageProcessor.apply(ScanImageProcessor.decodeOrThrow(context, u, 3200), PageEdit(), ImageQuality.MEDIUM) } },
            ExportSettings(ocr = true), now = Date(0),
            ocr = { throw IllegalStateException("ML Kit model not downloaded") },
        )
        assertEquals(1, files.size)
        assertTrue(files[0].name, files[0].name.matches(Regex("""iloveyoupdf\.org-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.pdf""")))
        PDDocument.load(files[0]).use { doc ->
            assertEquals(2, doc.numberOfPages)
            assertTrue(!PDFTextStripper().getText(doc).contains("iloveyoupdf.org"))
        }
        assertFalse("no .txt without OCR text", File(out, files[0].nameWithoutExtension + ".txt").exists())
    }

    /** "Imagem → PDF / ferramentas de imagem" had the same bounds-only bug. */
    @Test fun imageToolsProcessReadsTheImage() {
        val r = ImageProcessor.process(context, Uri.fromFile(jpeg(800, 600, "tool.jpg")), PdfRasterizer.ImageFormat.JPEG, 80, 50)
        assertEquals(400, r.width)
    }
}
