package com.iloveyoupdf.app.scan

import android.content.Context
import android.graphics.Bitmap
import java.io.File
import java.util.Date

/** Builds the output PDFs: one with every page, or one per image (named -01, -02, …). */
class ScanExporter(private val context: Context, private val outDir: File) {

    fun export(pages: List<() -> Bitmap>, settings: ExportSettings, now: Date = Date()): List<File> {
        outDir.mkdirs()
        val writer = ScanPdfWriter(context)
        return when (settings.mode) {
            OutputMode.SINGLE_PDF -> {
                val file = File(outDir, ScanNaming.pdf(now))
                file.outputStream().use { writer.write(pages.map { it() }, settings.format, settings.quality, it) }
                listOf(file)
            }
            OutputMode.PDF_PER_IMAGE -> pages.mapIndexed { i, page ->
                File(outDir, ScanNaming.pdf(now, i + 1)).also { file ->
                    file.outputStream().use { writer.write(listOf(page()), settings.format, settings.quality, it) }
                }
            }
        }
    }
}
