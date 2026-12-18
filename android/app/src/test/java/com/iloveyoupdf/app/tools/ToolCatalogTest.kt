package com.iloveyoupdf.app.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ToolCatalogTest {

    /** web/src/lib/tools.ts, the site's list (tests run with the app module as working dir). */
    private val webTools: String? = listOf("../../web/src/lib/tools.ts", "../web/src/lib/tools.ts")
        .map(::File).firstOrNull { it.isFile }?.readText()

    private val webEntries: List<Map<String, String>> by lazy {
        val body = webTools!!.substringAfter("export const TOOLS").substringBefore("export const getTool")
        body.split("{ id: \"").drop(1).map { block ->
            fun grab(re: String) = Regex(re).find(block)!!.groupValues[1]
            mapOf("id" to block.substringBefore('"'), "group" to grab("""group: "(\w+)""""),
                "min" to grab("""min: (\d+)"""), "max" to grab("""max: (\d+)"""), "out" to grab("""out: "(\w+)""""))
        }
    }

    @Test fun `every tool of the site is in the app, in the same group, with the same limits`() {
        assertNotNull("web/src/lib/tools.ts not found", webTools)
        assertEquals(59, webEntries.size)
        for (w in webEntries) {
            val t = ToolCatalog.byId(w["id"]!!)
            assertNotNull("missing ${w["id"]}", t)
            assertEquals(w["id"], w["group"], t!!.group.id)
            assertEquals(w["id"], w["min"]!!.toInt(), t.min)
            assertEquals(w["id"], w["max"]!!.toInt(), t.max)
            assertEquals(w["id"], w["out"], t.out)
        }
        assertEquals(webEntries.size, ToolCatalog.tools.size)
    }

    @Test fun `document conversions accept supported sources only`() {
        for ((id, ext) in mapOf("epub-to-pdf" to "EPUB", "markdown-to-pdf" to "md", "eml-to-pdf" to "eml",
            "csv-to-pdf" to "tsv", "pdf-to-epub" to "pdf", "pdf-to-html" to "pdf")) {
            val tool = ToolCatalog.byId(id)!!
            assertTrue(tool.usesServer)
            assertTrue(tool.accepts("example.$ext"))
            assertEquals(id == "eml-to-pdf", tool.accepts("example.MSG"))
        }
    }

    @Test fun `field names and defaults match the site`() {
        for (t in ToolCatalog.tools) for (f in t.fields) {
            assertTrue("${t.id}.${f.name} not on the site", webTools!!.contains("name: \"${f.name}\""))
        }
        val ocr = ToolCatalog.byId("ocr-pdf")!!.fields.single() as Field.Select
        assertEquals(OcrLanguages.CODES, ocr.choices)
        assertEquals("por", ocr.default)
    }

    @Test fun `light tools run on the device, the rest on the server`() {
        val local = ToolCatalog.tools.filter { it.isLocal }.map { it.id }.toSet()
        assertEquals(setOf("scan-to-pdf", "sign-pdf", "merge-pdf", "split-pdf", "compress-pdf", "protect-pdf", "unlock-pdf", "jpg-to-pdf",
            "compress-image", "resize-image", "convert-to-jpg", "remove-pages", "extract-pages", "pdf-to-markdown", "edit-pdf", "workflows", "pdf-forms", "invoice-reader", "xml-to-danfe",
            "dxf-to-pdf", "pdf-to-dxf", "heic-to-pdf", "heic-to-jpg", "webp-to-pdf", "webp-to-png", "pdf-to-png", "pdf-to-svg",
            "remove-blank-pages", "remove-duplicate-pages", "split-pdf-by-size", "split-pdf-by-bookmarks"), local)
        for (id in listOf("word-to-pdf", "ocr-pdf", "pdf-to-pdfa", "watermark", "page-numbers", "redact-pdf",
            "crop-pdf", "repair-pdf", "extract-text", "compare-pdf", "html-to-pdf", "pdf-to-jpg", "organize-pdf", "rotate-pdf", "translate-pdf", "sanitize-pdf", "tiff-to-pdf")) {
            assertTrue(id, ToolCatalog.byId(id)!!.usesServer)
        }
        assertEquals(Runner.Local(ToolCatalog.Routes.SIGN), ToolCatalog.byId("sign-pdf")!!.runner)
        assertEquals(Runner.Compare, ToolCatalog.byId("compare-pdf")!!.runner)
    }

    @Test fun `every tool and group has its strings`() {
        for (g in ToolGroup.entries) assertNotNull(ToolStrings.byKey["group_${g.id}"])
        for (t in ToolCatalog.tools) {
            assertNotNull(t.id, ToolStrings.byKey["tool_${t.id.replace('-', '_')}_name"])
            for (f in t.fields) {
                assertNotNull("${t.id}.${f.name}", ToolStrings.byKey["field_${f.name}_label"])
                // OCR language names come from the system's locale data (OcrLanguages), not the site.
                if (f is Field.Select && f.name != "languages") for (c in f.choices) {
                    assertNotNull("${f.name}.$c", ToolStrings.byKey["field_${f.name}_${ToolCatalog.choiceKey(c).replace('-', '_')}"])
                }
            }
        }
    }

    @Test fun `accepts by extension`() {
        val word = ToolCatalog.byId("word-to-pdf")!!
        assertTrue(word.accepts("Relatório.DOCX"))
        assertFalse(word.accepts("foto.png"))
    }

    @Test fun `search ignores case and accents and needs every word`() {
        val names = mapOf("compress-pdf" to "Comprimir PDF", "word-to-pdf" to "Word para PDF", "ocr-pdf" to "OCR")
        val found = ToolCatalog.search("comprimir") { names[it.id] ?: "" }.map { it.id }
        assertTrue("compress-pdf" in found)
        assertEquals(listOf("ocr-pdf"), ToolCatalog.search("ÓCR") { names[it.id] ?: "" }.map { it.id })
        assertTrue(ToolCatalog.search("word pdf") { names[it.id] ?: "" }.any { it.id == "word-to-pdf" })
        assertEquals(ToolCatalog.tools.size, ToolCatalog.search("  ") { "" }.size)
    }

    @Test fun `diff marks added and removed lines`() {
        val d = TextDiff.diff("a\nb\nc", "a\nc\nd")
        assertEquals(listOf(TextDiff.Kind.SAME, TextDiff.Kind.REMOVED, TextDiff.Kind.SAME, TextDiff.Kind.ADDED), d.map { it.kind })
    }

    @Test fun `OCR languages are exactly the server's OCR_LANGS`() {
        val compose = listOf("../../docker-compose.yml", "../docker-compose.yml").map(::File).first { it.isFile }.readText()
        val langs = Regex("""OCR_LANGS:-([^}]+)}""").find(compose)!!.groupValues[1].trim().split(" ")
        assertEquals(17, langs.size)
        assertEquals(langs.toSet(), OcrLanguages.CODES.toSet())
    }

    @Test fun `OCR language names are localized`() {
        val pt = java.util.Locale.forLanguageTag("pt-BR")
        assertEquals("Português", OcrLanguages.label("por", pt))
        assertEquals("Inglês", OcrLanguages.label("eng", pt))
        assertEquals("Japanese", OcrLanguages.label("jpn", java.util.Locale.ENGLISH))
        assertEquals("Alemán", OcrLanguages.label("deu", java.util.Locale.forLanguageTag("es")))
        assertTrue(OcrLanguages.label("chi_tra", java.util.Locale.ENGLISH).startsWith("Chinese"))
        assertEquals("spa", OcrLanguages.forLocale(java.util.Locale.forLanguageTag("es-MX")))
        assertEquals("por", OcrLanguages.forLocale(java.util.Locale.forLanguageTag("xx")))
    }
}
