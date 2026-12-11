package com.iloveyoupdf.app.share

import android.content.Intent
import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ShareRoutingTest {
    private fun pdf(n: String = "a.pdf") = SharedFile(n, "application/pdf", "content://x/$n")
    private fun jpg(n: String = "foto.jpg") = SharedFile(n, "image/jpeg", "content://x/$n")
    private fun ids(files: List<SharedFile>) = ShareRouting.choices(files).map { (it as? ShareChoice.UseTool)?.tool?.id ?: "open" }

    @Test fun extensionComesFromNameOrMime() {
        assertEquals("pdf", SharedFile("relatorio", "application/pdf", "u").extension)
        assertEquals("relatorio.pdf", SharedFile("relatorio", "application/pdf", "u").nameWithExtension)
        assertEquals("png", SharedFile("x.PNG", null, "u").extension)
        assertEquals("", SharedFile("x", "application/zip", "u").extension)
    }

    @Test fun onePdfOffersOpenThenLocalThenServerTools() {
        val ids = ids(listOf(pdf()))
        assertEquals("open", ids.first())
        assertTrue("compress-pdf" !in ids) // local screen that picks its own file
        assertTrue("ocr-pdf" in ids && "pdf-to-word" in ids && "watermark" in ids)
        assertFalse("merge-pdf" in ids) // needs 2+
        assertFalse("sign-pdf" in ids)
    }

    @Test fun manyPdfsOfferMergeFirstAndNoOpen() {
        val ids = ids(listOf(pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf")))
        assertEquals("merge-pdf", ids.first())
        assertFalse("open" in ids)
        assertFalse("ocr-pdf" in ids) // single-file tool
    }

    @Test fun twoPdfsAlsoOfferCompare() {
        assertTrue("compare-pdf" in ids(listOf(pdf("a.pdf"), pdf("b.pdf"))))
    }

    @Test fun imagesGoToTheScanner() {
        val ids = ids(listOf(jpg("1.jpg"), jpg("2.jpg")))
        assertEquals("scan-to-pdf", ids.first())
        assertFalse("merge-pdf" in ids)
    }

    @Test fun mixedFilesHaveNoCommonTool() {
        assertTrue(ShareRouting.choices(listOf(pdf(), jpg())).isEmpty())
        assertTrue(ShareRouting.choices(emptyList()).isEmpty())
    }

    @Test fun readsSendAndSendMultiple() {
        val one = Uri.parse("content://x/1")
        val two = Uri.parse("content://x/2")
        val send = Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, one)
        assertEquals(listOf(one), ShareRouting.urisOf(send))
        val many = Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(one, two))
        assertEquals(listOf(one, two), ShareRouting.urisOf(many))
        assertEquals(listOf(one), ShareRouting.urisOf(Intent(Intent.ACTION_VIEW, one)))
        assertTrue(ShareRouting.urisOf(Intent(Intent.ACTION_MAIN)).isEmpty())
    }

    @Test fun inboxHandsFilesToTheChosenToolOnce() {
        SharedInbox.handTo("ocr-pdf", listOf(pdf()))
        assertTrue(SharedInbox.take("merge-pdf").isEmpty())
        assertEquals(1, SharedInbox.take("ocr-pdf").size)
        assertTrue(SharedInbox.take("ocr-pdf").isEmpty())
    }
}
