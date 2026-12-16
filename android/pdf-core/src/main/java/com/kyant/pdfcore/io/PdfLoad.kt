package com.kyant.pdfcore.io

import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import java.io.File
import java.io.InputStream

/**
 * The one way the app opens a PDF with PdfBox. A plain `PDDocument.load` keeps the whole file and
 * every decoded stream in RAM, so one huge or "decompression bomb" PDF could take the app down
 * with OutOfMemoryError. Here PdfBox's scratch buffer uses at most [MAX_RAM_BYTES] of heap and
 * spills the rest to temporary files in [tempDir] (the app's cacheDir, set by IlypApplication).
 */
object PdfLoad {
    /** Heap PdfBox may use per document before spilling to disk. */
    const val MAX_RAM_BYTES: Long = 32L * 1024 * 1024

    /** Where the scratch files go; IlypApplication points it at cacheDir/pdfbox-tmp. */
    @Volatile var tempDir: File? = null

    fun memory(): MemoryUsageSetting {
        val dir = tempDir ?: File(System.getProperty("java.io.tmpdir") ?: ".")
        dir.mkdirs()
        return MemoryUsageSetting.setupMixed(MAX_RAM_BYTES).setTempDir(dir)
    }

    fun load(file: File): PDDocument = PDDocument.load(file, memory())
    fun load(file: File, password: String?): PDDocument = PDDocument.load(file, password.orEmpty(), memory())
    fun load(input: InputStream): PDDocument = PDDocument.load(input, memory())
    fun load(input: InputStream, password: String?): PDDocument = PDDocument.load(input, password.orEmpty(), memory())
    fun load(bytes: ByteArray): PDDocument = PDDocument.load(bytes, "", null, null, memory())
}
