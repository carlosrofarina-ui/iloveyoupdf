package com.iloveyoupdf.app.share

import android.content.Intent
import android.net.Uri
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
class IncomingFilesTest {
    @Test fun pdfAndImagesAreAccepted() {
        assertNull(IncomingFiles.check("a.pdf", "application/pdf", 1000))
        assertNull(IncomingFiles.check("foto", "image/jpeg", 1000))
        assertNull(IncomingFiles.check("scan.HEIC", null, -1))
        assertNull(IncomingFiles.check("doc.pdf", "application/octet-stream", 10))
    }

    @Test fun invalidTypesAreRefused() {
        assertEquals(IncomingProblem.UNSUPPORTED_TYPE, IncomingFiles.check("a.zip", "application/zip", 10))
        assertEquals(IncomingProblem.UNSUPPORTED_TYPE, IncomingFiles.check("x", null, 10))
        assertEquals(IncomingProblem.UNSUPPORTED_TYPE, IncomingFiles.check("notes.txt", "text/plain", 10))
    }

    @Test fun largeFilesAreRefused() {
        assertEquals(IncomingProblem.TOO_LARGE, IncomingFiles.check("a.pdf", "application/pdf", IncomingFiles.MAX_BYTES + 1))
        assertNull(IncomingFiles.check("a.pdf", "application/pdf", IncomingFiles.MAX_BYTES))
    }

    @Test fun cacheNameIsSafeAndKeepsExtension() {
        assertEquals("0_rel.pdf", IncomingFiles.cacheName(0, "rel", "pdf"))
        assertEquals("1_b.pdf", IncomingFiles.cacheName(1, "../../a/b.pdf", "pdf"))
        assertFalse(IncomingFiles.cacheName(2, "a:b*c?.jpg", "jpg").contains(':'))
    }

    @Test fun sendSingleAndMultipleAndInvalidIntents() {
        val a = Uri.parse("content://x/a.pdf"); val b = Uri.parse("content://x/b.jpg")
        val one = Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, a)
        assertEquals(listOf(a), ShareRouting.urisOf(one))
        val many = Intent(Intent.ACTION_SEND_MULTIPLE).setType("*/*").putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(a, b))
        assertEquals(listOf(a, b), ShareRouting.urisOf(many))
        assertTrue(ShareRouting.urisOf(Intent(Intent.ACTION_SEND)).isEmpty())
        assertTrue(ShareRouting.urisOf(Intent("other")).isEmpty())
        assertTrue(ShareRouting.urisOf(null).isEmpty())
    }

    @Test fun choicesAreFilteredByType() {
        val pdfs = listOf(SharedFile("a.pdf", "application/pdf", "u1"), SharedFile("b.pdf", "application/pdf", "u2"))
        val ids = ShareRouting.choices(pdfs).mapNotNull { (it as? ShareChoice.UseTool)?.tool?.id }
        assertTrue("merge-pdf" in ids)
        assertFalse("scan-to-pdf" in ids)
        val imgs = listOf(SharedFile("a.jpg", "image/jpeg", "u1"), SharedFile("b.png", "image/png", "u2"))
        val imgIds = ShareRouting.choices(imgs).mapNotNull { (it as? ShareChoice.UseTool)?.tool?.id }
        assertTrue("scan-to-pdf" in imgIds)
        assertFalse("merge-pdf" in imgIds)
    }
}
