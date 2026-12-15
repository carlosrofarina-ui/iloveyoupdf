package com.iloveyoupdf.app.share

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import android.os.Looper
import android.os.ParcelFileDescriptor
import androidx.test.core.app.ApplicationProvider
import com.chethan616.clearpdf.DocumentActivity
import com.chethan616.clearpdf.MainActivity
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * "Abrir com → iloveyoupdf" from WhatsApp: ACTION_VIEW of a `content://` URI that has no file
 * path, no DISPLAY_NAME/SIZE columns and only a temporary grant (revoked when the window is
 * restored later). Opening it must never crash the app.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ExternalViewIntentTest {

    /** Stand-in for com.whatsapp.provider.media: bytes only, no metadata. */
    class ChatMediaProvider : ContentProvider() {
        override fun onCreate() = true
        override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor? {
            if (revoked) throw SecurityException("Permission Denial: grant revoked")
            return null
        }
        override fun getType(uri: Uri) = "application/pdf"
        override fun insert(uri: Uri, values: ContentValues?): Uri? = null
        override fun delete(uri: Uri, s: String?, a: Array<out String>?) = 0
        override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<out String>?) = 0
        override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
            if (revoked) throw SecurityException("Permission Denial: grant revoked")
            return ParcelFileDescriptor.open(file!!, ParcelFileDescriptor.MODE_READ_ONLY)
        }

        companion object {
            @Volatile var file: File? = null
            @Volatile var revoked = false
        }
    }

    private val authority = "com.whatsapp.provider.media"
    private val uri = Uri.parse("content://$authority/item/52375")

    @Before fun setUp() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        PDFBoxResourceLoader.init(ctx)
        val pdf = File.createTempFile("whatsapp", ".pdf")
        PDDocument().use { d -> repeat(3) { d.addPage(PDPage(PDRectangle.A4)) }; d.save(pdf) }
        ChatMediaProvider.file = pdf
        ChatMediaProvider.revoked = false
        Robolectric.buildContentProvider(ChatMediaProvider::class.java).create(authority)
        // Diagnostic watchdog: a hang dumps every thread into the uploaded reports and ends the run.
        Thread {
            try { Thread.sleep(120_000) } catch (_: InterruptedException) { return@Thread }
            val dump = Thread.getAllStackTraces().entries.joinToString("\n\n") { (t, st) ->
                "${t.name} ${t.state}\n" + st.joinToString("\n") { "    at $it" }
            }
            File("build/reports").mkdirs()
            File("build/reports/hang-dump.txt").writeText(dump)
            System.exit(3)
        }.apply { isDaemon = true; name = "hang-watchdog" }.also { watchdog = it }.start()
    }

    private var watchdog: Thread? = null

    @org.junit.After fun tearDown() { watchdog?.interrupt() }

    private fun viewIntent() = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, "application/pdf")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

    private fun settle() {
        repeat(20) {
            shadowOf(Looper.getMainLooper()).idleFor(250, TimeUnit.MILLISECONDS)
            Thread.sleep(25)
        }
    }

    @Test fun mainActivityForwardsTheDocumentWithTheGrant() {
        val ctrl = Robolectric.buildActivity(MainActivity::class.java, viewIntent().setClass(
            ApplicationProvider.getApplicationContext(), MainActivity::class.java)).setup()
        settle()
        val next = shadowOf(ctrl.get()).nextStartedActivity
        assertNotNull(next)
        assertEquals(DocumentActivity::class.java.name, next.component?.className)
        assertEquals(uri, next.data)
        assert(next.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
    }

    @Test fun documentWindowOpensAChatPdfWithoutNameOrSize() {
        val intent = viewIntent().setClass(ApplicationProvider.getApplicationContext(), DocumentActivity::class.java)
        Robolectric.buildActivity(DocumentActivity::class.java, intent).setup()
        settle()
    }

    @Test fun documentWindowRestoredAfterTheGrantIsGoneDoesNotCrash() {
        val intent = viewIntent().setClass(ApplicationProvider.getApplicationContext(), DocumentActivity::class.java)
        ChatMediaProvider.revoked = true
        Robolectric.buildActivity(DocumentActivity::class.java, intent).setup(Bundle())
        settle()
    }
}
