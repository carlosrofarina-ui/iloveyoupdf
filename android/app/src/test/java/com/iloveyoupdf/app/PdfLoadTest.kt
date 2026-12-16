package com.iloveyoupdf.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.kyant.pdfcore.io.PdfLoad
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.cos.COSName
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.common.PDStream
import com.tom_roush.pdfbox.pdmodel.encryption.AccessPermission
import com.tom_roush.pdfbox.pdmodel.encryption.StandardProtectionPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PdfLoadTest {
    private lateinit var ctx: Context
    private lateinit var tmp: File

    @Before fun init() {
        ctx = ApplicationProvider.getApplicationContext()
        PDFBoxResourceLoader.init(ctx)
        tmp = File(ctx.cacheDir, "pdfbox-tmp-test").apply { deleteRecursively(); mkdirs() }
        PdfLoad.tempDir = tmp
    }

    @Test fun memorySettingIsBoundedAndSpillsToCache() {
        val m = PdfLoad.memory()
        assertTrue(m.useMainMemory())
        assertTrue(m.useTempFile())
        assertEquals(PdfLoad.MAX_RAM_BYTES, m.maxMainMemoryBytes)
        assertEquals(tmp.absolutePath, m.tempDir.absolutePath)
    }

    /**
     * ~1500 pages each carrying a 32 KB content stream (~48 MB of page data, above the
     * RAM cap) loads, walks every page and saves again inside the 1 GB test heap.
     */
    @Test fun largeSyntheticPdfLoadsWithinTheCap() {
        val big = File(ctx.cacheDir, "big.pdf")
        val filler = ("0 0 m 1 1 l S\n".repeat(32 * 1024 / 14)).toByteArray()
        PDDocument().use { d ->
            repeat(1500) {
                val p = PDPage(PDRectangle.A4)
                val s = PDStream(d)
                s.createOutputStream().use { it.write(filler) }
                p.setContents(s)
                d.addPage(p)
            }
            d.save(big)
        }
        assertTrue("synthetic PDF should exceed the RAM cap", big.length() > PdfLoad.MAX_RAM_BYTES)

        PdfLoad.load(big).use { d ->
            assertEquals(1500, d.numberOfPages)
            var bytes = 0L
            for (p in d.pages) bytes += p.cosObject.getDictionaryObject(COSName.CONTENTS).let { if (it != null) 1 else 0 }
            assertEquals(1500L, bytes)
            d.save(File(ctx.cacheDir, "big-out.pdf"))
        }
        big.inputStream().use { PdfLoad.load(it).use { d -> assertEquals(1500, d.numberOfPages) } }
    }

    @Test fun passwordProtectedPdfOpensWithPassword() {
        val f = File(ctx.cacheDir, "locked.pdf")
        PDDocument().use { d ->
            d.addPage(PDPage(PDRectangle.A4))
            d.protect(StandardProtectionPolicy("owner", "1234", AccessPermission()).apply { encryptionKeyLength = 128 })
            d.save(f)
        }
        PdfLoad.load(f, "1234").use { assertEquals(1, it.numberOfPages) }
        f.inputStream().use { PdfLoad.load(it, "1234").use { d -> assertEquals(1, d.numberOfPages) } }
        PdfLoad.load(f.readBytes().let { File(ctx.cacheDir, "copy.pdf").apply { writeBytes(it) } }, "1234").close()
    }
}
