package com.iloveyoupdf.app.links

import com.iloveyoupdf.app.tools.Runner
import com.iloveyoupdf.app.tools.ToolCatalog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class AppLinkRouterTest {

    private fun https(path: String, host: String = "iloveyoupdf.org") = AppLinkRouter.parse("https", host, path)

    @Test
    fun everyToolUrlOpensItsScreenInEveryAppLanguage() {
        val expectedLocale = mapOf("pt-BR" to "pt-BR", "es" to "es", "en" to "en")
        for (tool in ToolCatalog.tools) {
            val expectedRoute = (tool.runner as? Runner.Local)?.route ?: "remote_tool/${tool.id}"
            for ((site, app) in expectedLocale) {
                assertEquals("/$site/${tool.id}", AppLink(expectedRoute, app), https("/$site/${tool.id}"))
            }
        }
    }

    @Test
    fun knownToolsLandOnTheRightScreens() {
        assertEquals(AppLink("merge_pdf", "pt-BR"), https("/pt-BR/merge-pdf"))
        assertEquals(AppLink("compress_pdf", "en"), https("/en/compress-pdf/"))
        assertEquals(AppLink("scan_document", "es"), https("/es/scan-to-pdf"))
        assertEquals(AppLink("sign_pdf_visual", "en"), https("/en/sign-pdf"))
        assertEquals(AppLink("remote_tool/ocr-pdf", "pt-BR"), https("/pt-BR/ocr-pdf"))
        assertEquals(AppLink("remote_tool/word-to-pdf", "es"), https("/es/word-to-pdf"))
    }

    @Test
    fun localeIsNormalisedAndUnsupportedOnesKeepTheCurrentLanguage() {
        assertEquals("pt-BR", https("/pt/merge-pdf")!!.locale)
        assertEquals("pt-BR", https("/pt-br/merge-pdf")!!.locale)
        assertEquals("es", https("/es-419/merge-pdf")!!.locale)
        assertEquals("en", https("/en-US/merge-pdf")!!.locale)
        assertEquals(AppLink("merge_pdf", null), https("/fr/merge-pdf"))
        assertEquals(AppLink("merge_pdf", null), https("/zh-CN/merge-pdf"))
    }

    @Test
    fun wwwHostAndLocalelessPathsWork() {
        assertEquals(AppLink("merge_pdf", "en"), https("/en/merge-pdf", host = "www.iloveyoupdf.org"))
        assertEquals(AppLink("merge_pdf", null), https("/merge-pdf"))
        assertEquals(AppLink(null, "es"), https("/es"))
        assertEquals(AppLink(null, null), https("/"))
    }

    @Test
    fun unknownToolsFallBackToHomeAndForeignLinksAreIgnored() {
        assertEquals(AppLink(null, "en"), https("/en/login"))
        assertNull(https("/en/merge-pdf", host = "example.com"))
        assertNull(AppLinkRouter.parse("content", "media", "/x.pdf"))
        assertNull(AppLinkRouter.parse(null, null, null))
    }

    @Test
    fun customSchemeShortcuts() {
        assertEquals(AppLink("merge_pdf", null), AppLinkRouter.parse("iloveyoupdf", "merge", ""))
        assertEquals(AppLink("compress_pdf", null), AppLinkRouter.parse("iloveyoupdf", "compress", null))
        assertEquals(AppLink("pdf_viewer", null), AppLinkRouter.parse("iloveyoupdf", "open", null))
        assertEquals(AppLink("create_pdf", null), AppLinkRouter.parse("iloveyoupdf", "create", null))
        assertEquals(AppLink("remote_tool/ocr-pdf", null), AppLinkRouter.parse("iloveyoupdf", "tool", "/ocr-pdf"))
        assertEquals(AppLink(null, null), AppLinkRouter.parse("iloveyoupdf", "nope", null))
    }

    /** The manifest's verified filter must claim every tool path, and only tool paths. */
    @Test
    fun manifestDeclaresAnAutoVerifiedFilterForEveryTool() {
        val manifest = listOf("src/main/AndroidManifest.xml", "app/src/main/AndroidManifest.xml")
            .map(::File).first { it.exists() }.readText()
        assertTrue(manifest.contains("android:autoVerify=\"true\""))
        assertTrue(manifest.contains("android:host=\"iloveyoupdf.org\""))
        for (tool in ToolCatalog.tools) {
            assertTrue("missing ${tool.id}", manifest.contains("android:pathPattern=\"/.*/${tool.id}\""))
        }
    }

    @Test
    fun shortcutsTargetTheRealPackage() {
        val xml = listOf("src/main/res/xml/shortcuts.xml", "app/src/main/res/xml/shortcuts.xml")
            .map(::File).first { it.exists() }.readText()
        assertTrue(xml.contains("android:targetPackage=\"com.iloveyoupdf.app\""))
        Regex("android:data=\"([^\"]+)\"").findAll(xml).forEach { m ->
            val uri = m.groupValues[1]
            val host = uri.removePrefix("iloveyoupdf://").substringBefore('/')
            val path = uri.removePrefix("iloveyoupdf://").removePrefix(host)
            assertTrue("dead shortcut $uri", AppLinkRouter.parse("iloveyoupdf", host, path)?.route != null)
        }
    }
}
