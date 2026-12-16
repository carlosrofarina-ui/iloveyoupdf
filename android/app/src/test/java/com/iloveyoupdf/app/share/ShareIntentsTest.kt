package com.iloveyoupdf.app.share

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ShareIntentsTest {
    private val a = Uri.parse("content://com.iloveyoupdf.app.provider/scan_images/results/a.pdf")
    private val b = Uri.parse("content://com.iloveyoupdf.app.provider/scan_images/results/b.pdf")

    @Test fun singleFileIsSendWithStreamClipAndGrant() {
        val i = ShareIntents.send(listOf(a), "application/pdf")
        assertEquals(Intent.ACTION_SEND, i.action)
        assertEquals("application/pdf", i.type)
        @Suppress("DEPRECATION") assertEquals(a, i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
        assertEquals(1, i.clipData!!.itemCount)
        assertEquals(a, i.clipData!!.getItemAt(0).uri)
        assertTrue(i.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
    }

    @Test fun severalFilesAreSendMultiple() {
        val i = ShareIntents.send(listOf(a, b), "application/pdf")
        assertEquals(Intent.ACTION_SEND_MULTIPLE, i.action)
        @Suppress("DEPRECATION") assertEquals(listOf(a, b), i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM))
        assertEquals(2, i.clipData!!.itemCount)
        assertEquals(b, i.clipData!!.getItemAt(1).uri)
        assertTrue(i.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
    }

    @Test fun chooserCarriesTheGrantToThePickedApp() {
        val target = ShareIntents.send(listOf(a), "application/pdf")
        val c = ShareIntents.chooser(target, "Compartilhar")
        assertEquals(Intent.ACTION_CHOOSER, c.action)
        assertEquals(a, c.clipData!!.getItemAt(0).uri)
        assertTrue(c.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
        assertTrue(c.flags and Intent.FLAG_ACTIVITY_NEW_TASK != 0)
    }

    @Test fun openWithIsViewWithType() {
        val v = ShareIntents.view(a, "application/pdf")
        assertEquals(Intent.ACTION_VIEW, v.action)
        assertEquals(a, v.data)
        assertEquals("application/pdf", v.type)
        assertTrue(v.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
    }

    @Test fun mimeTypes() {
        assertEquals("application/pdf", ShareIntents.mimeFor("Supermix NF 52375.PDF"))
        assertEquals("image/jpeg", ShareIntents.mimeFor("pagina.jpg"))
        assertEquals("application/octet-stream", ShareIntents.mimeFor("sem-extensao"))
        assertEquals("application/pdf", ShareIntents.commonMime(listOf("application/pdf", "application/pdf")))
        assertEquals("image/*", ShareIntents.commonMime(listOf("image/jpeg", "image/png")))
        assertEquals("*/*", ShareIntents.commonMime(listOf("image/jpeg", "application/pdf")))
    }

    @Test fun appFilesBecomeFileProviderUris() {
        resetFileProviderCache()
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val queued = File(ctx.filesDir, "queue-results/r.pdf").apply { parentFile!!.mkdirs(); writeText("x") }
        val cached = File(ctx.cacheDir, "results/r.pdf").apply { parentFile!!.mkdirs(); writeText("x") }
        for (f in listOf(queued, cached)) {
            val u = ShareIntents.contentUri(ctx, f)
            assertEquals("content", u.scheme)
            assertEquals(ctx.packageName + ".provider", u.authority)
        }
        assertEquals("content", ShareIntents.shareableUri(ctx, Uri.fromFile(cached)).scheme)
    }
}
