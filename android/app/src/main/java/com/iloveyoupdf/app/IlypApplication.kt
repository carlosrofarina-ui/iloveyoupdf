package com.iloveyoupdf.app

import android.app.Application
import com.iloveyoupdf.app.crash.CrashReporter

/** Installs the on-device crash reporter before anything else runs. */
class IlypApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        com.kyant.pdfcore.io.PdfLoad.tempDir = java.io.File(cacheDir, "pdfbox-tmp").apply { mkdirs() }
        CrashReporter.install(this)
    }
}
