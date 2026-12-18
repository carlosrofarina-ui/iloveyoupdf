package com.iloveyoupdf.app.convert

import com.iloveyoupdf.app.tools.Runner
import com.iloveyoupdf.app.tools.ToolCatalog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mirrors web/tests/convert.test.ts. */
class ConvertTest {
    @Test fun `page selection like the site`() {
        assertEquals(listOf(1, 2, 3), Convert.parsePages("", 3))
        assertEquals(listOf(1, 2), Convert.parsePages(" all ", 2))
        assertEquals(listOf(1, 2, 3, 5), Convert.parsePages("1-3, 5", 6))
        assertEquals(listOf(4, 5, 6), Convert.parsePages("4-", 6))
        assertEquals(listOf(2, 1), Convert.parsePages("2,2,1", 3))
        assertEquals(listOf(3, 2, 1), Convert.parsePages("3-1", 3))
        assertNull(Convert.parsePages("0", 3))
        assertNull(Convert.parsePages("4", 3))
        assertNull(Convert.parsePages("a-b", 3))
        assertEquals(listOf(1, 2), Convert.parsePages("1,,2", 3))
    }

    @Test fun `output names`() {
        assertEquals("Foto.jpg", Convert.outName("Foto.HEIC", "jpg"))
        assertEquals("doc-3.png", Convert.outName("doc.pdf", "png", 3))
        assertEquals("noext.pdf", Convert.outName("noext", "pdf"))
    }

    @Test fun `svg has the page image and escaped, placed text`() {
        val svg = Convert.pageSvg(200f, 100f, "data:image/png;base64,AAAA", listOf(Convert.TextRun("R&D <ok> \"x\"", 10f, 80f, 12f, 50f), Convert.TextRun("  ", 0f, 0f, 1f, 0f)))
        assertTrue(svg.startsWith("<?xml"))
        assertTrue(svg.contains("viewBox=\"0 0 200 100\""))
        assertTrue(svg.contains("<image href=\"data:image/png;base64,AAAA\" x=\"0\" y=\"0\" width=\"200\" height=\"100\""))
        assertTrue(svg.contains("R&amp;D &lt;ok&gt; &quot;x&quot;"))
        assertTrue(svg.contains("transform=\"matrix(12 0 0 12 10 80)\""))
        assertTrue(svg.contains("textLength=\"4.1667\""))
        assertEquals(1, Regex("<text").findAll(svg).count())
    }

    @Test fun `render scale is capped`() {
        assertEquals(150 / 72f, Convert.renderScale(595f, 842f, 150), 1e-4f)
        val s = Convert.renderScale(595f, 842f, 600)
        assertTrue(595 * s * 842 * s <= 40_000_001)
    }

    @Test fun `every on-device conversion is a local tool of the catalog and TIFF goes to the server`() {
        for ((id, _) in Convert.SPECS) {
            val t = ToolCatalog.byId(id)!!
            assertEquals(Runner.Local(ToolCatalog.Routes.convert(id)), t.runner)
        }
        assertFalse(ToolCatalog.byId("tiff-to-pdf")!!.isLocal)
        assertTrue(ToolCatalog.byId("heic-to-jpg")!!.accepts("IMG_0001.HEIC"))
        assertTrue(ToolCatalog.byId("tiff-to-pdf")!!.accepts("fax.tif"))
    }
}
