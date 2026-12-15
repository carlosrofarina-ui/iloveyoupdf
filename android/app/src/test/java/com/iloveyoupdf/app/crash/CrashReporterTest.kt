package com.iloveyoupdf.app.crash

import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CrashReporterTest {
    private val ctx = ApplicationProvider.getApplicationContext<Context>()

    @Test fun reportHasVersionDeviceAndStackOnly() {
        val e = IllegalStateException("Permission Denial: content://com.whatsapp.provider.media/item/Supermix NF.pdf")
        val r = CrashReporter.format(e, "0.7.1", 8, "samsung", "SM-S921B", "16", 36, 0L)
        assertTrue(r.startsWith("iloveyoupdf 0.7.1 (8)"))
        assertTrue(r.contains("samsung SM-S921B · Android 16 (API 36)"))
        assertTrue(r.contains("1970-01-01 00:00:00 UTC"))
        assertTrue(r.contains("java.lang.IllegalStateException"))
        assertTrue(r.contains("at com.iloveyoupdf.app.crash.CrashReporterTest"))
        assertFalse(r.contains("whatsapp"))
        assertFalse(r.contains("Supermix"))
    }

    @Test fun sanitizeMasksUrisAndPaths() {
        assertEquals("open content://… failed", CrashReporter.sanitize("open content://x.y/z/a.pdf failed"))
        assertEquals("file /storage/…", CrashReporter.sanitize("file /storage/emulated/0/Download/Ana.pdf"))
    }

    @Test fun savedReportIsOfferedOnceAndMarksRecentCrash() {
        CrashReporter.clear(ctx)
        assertNull(CrashReporter.pending(ctx))
        val now = System.currentTimeMillis()
        CrashReporter.save(ctx, RuntimeException("boom"), now)
        assertTrue(CrashReporter.pending(ctx)!!.contains("RuntimeException: boom"))
        assertTrue(CrashReporter.crashedRecently(ctx, now + 5_000))
        assertFalse(CrashReporter.crashedRecently(ctx, now + CrashReporter.RECENT_CRASH_MS + 1))
        CrashReporter.clear(ctx)
        assertNull(CrashReporter.pending(ctx))
        assertFalse(CrashReporter.crashedRecently(ctx, now))
    }

    @Test fun shareIntentIsPlainText() {
        val i = CrashReporter.shareIntent("trace", "Relatório")
        assertEquals(Intent.ACTION_SEND, i.action)
        assertEquals("text/plain", i.type)
        assertEquals("trace", i.getStringExtra(Intent.EXTRA_TEXT))
    }
}
