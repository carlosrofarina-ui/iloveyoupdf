package com.iloveyoupdf.app.share

import android.content.Context
import android.os.Environment
import androidx.core.content.FileProvider
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** file_paths.xml: the FileProvider serves only the folders the app really shares. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class FilePathsTest {
    private val ctx = ApplicationProvider.getApplicationContext<Context>()
    private val authority get() = ctx.packageName + ".provider"

    @org.junit.Before fun reset() = resetFileProviderCache()

    private fun uriFor(f: File) = FileProvider.getUriForFile(ctx, authority, f.apply { parentFile?.mkdirs(); writeText("x") })

    private fun refused(f: File) {
        try {
            uriFor(f)
            fail("FileProvider must not serve $f")
        } catch (_: IllegalArgumentException) {
        }
    }

    @Test fun sharedFoldersAreServed() {
        val cache = listOf(
            "results", "shared", "incoming", "converted_pdfs", "decrypted_pdfs", "edited_images", "sheets", "docs",
            "flows/1", "forms", "sign", "photo-word", "translate", "split", "image_tools/run_1", "pdf_images/run_1",
            "imported_pdfs", "office-pdf",
        )
        for (d in cache) assertEquals("content", uriFor(File(ctx.cacheDir, "$d/a.pdf")).scheme)
        for (d in listOf("scans", "queue-results", "mirrored")) assertEquals("content", uriFor(File(ctx.filesDir, "$d/a.pdf")).scheme)
        val dl = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
        if (dl != null) assertTrue(uriFor(File(dl, "a.pdf")).toString().startsWith("content://$authority/"))
        val docs = ctx.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS)
        if (docs != null) assertEquals("content", uriFor(File(docs, "mirrored/a.pdf")).scheme)
    }

    @Test fun privateFoldersAreNotServed() {
        refused(File(ctx.cacheDir, "vault_open/1-secret.pdf"))
        refused(File(ctx.cacheDir, "pdfbox-tmp/scratch"))
        refused(File(ctx.cacheDir, "ocr_cache/x/1.txt"))
        refused(File(ctx.cacheDir, "loose-in-root.pdf"))
        refused(File(ctx.filesDir, "vault/slot1"))
        refused(File(ctx.filesDir, "signature_vault/s1"))
        val ext = ctx.getExternalFilesDir(null)
        if (ext != null) refused(File(ext, "elsewhere/a.pdf"))
    }
}

/** FileProvider caches its roots per authority in a static map; Robolectric gives each test a new dataDir. */
internal fun resetFileProviderCache() {
    runCatching {
        val f = androidx.core.content.FileProvider::class.java.getDeclaredField("sCache").apply { isAccessible = true }
        @Suppress("UNCHECKED_CAST")
        synchronized(f.get(null) as Any) { (f.get(null) as MutableMap<Any?, Any?>).clear() }
    }
}
