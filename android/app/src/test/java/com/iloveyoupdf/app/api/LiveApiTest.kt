package com.iloveyoupdf.app.api

import com.iloveyoupdf.app.tools.ToolCatalog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/**
 * Calls the real API (BuildConfig default, or -PapiBaseUrl=...). Runs only with -PliveApi=true:
 *   ./gradlew :app:testDebugUnitTest -PliveApi=true --tests '*LiveApiTest*'
 * Fixtures: tests/fixtures at the repo root (the same ones scripts/smoke-api.sh uses).
 */
class LiveApiTest {
    @get:Rule val tmp = TemporaryFolder()
    private lateinit var client: ApiClient
    private lateinit var fixtures: File

    @Before fun setUp() {
        assumeTrue("live API test skipped (pass -PliveApi=true)", System.getProperty("liveApi") == "true")
        client = ApiClient(System.getProperty("apiBaseUrl") ?: "http://38.49.216.109:3080")
        fixtures = listOf("../../tests/fixtures", "../tests/fixtures").map(::File).first { it.isDirectory }
    }

    private fun upload(name: String, mime: String): UploadFile {
        val f = File(fixtures, name)
        return UploadFile(f.name, mime, f.length()) { f.inputStream() }
    }

    private fun ok(r: ApiResult): ApiResult.Success {
        assertTrue("API answered $r", r is ApiResult.Success)
        return r as ApiResult.Success
    }

    @Test fun merge() {
        val r = ok(client.run(ToolCatalog.byId("merge-pdf")!!,
            listOf(upload("sample.pdf", "application/pdf"), upload("sample2.pdf", "application/pdf")), emptyMap(), tmp.root))
        assertEquals("application/pdf", r.mime)
        assertTrue(r.file.readBytes().copyOf(5).decodeToString() == "%PDF-")
        println("merge: ${r.fileName} ${r.file.length()} bytes")
    }

    @Test fun compress() {
        val r = ok(client.run(ToolCatalog.byId("compress-pdf")!!, listOf(upload("sample.pdf", "application/pdf")),
            emptyMap(), tmp.root))
        assertTrue(r.file.readBytes().copyOf(5).decodeToString() == "%PDF-")
        println("compress: ${r.fileName} ${r.file.length()} bytes (from ${File(fixtures, "sample.pdf").length()})")
    }

    @Test fun wordToPdf() {
        val r = ok(client.run(ToolCatalog.byId("word-to-pdf")!!,
            listOf(upload("sample.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")), emptyMap(), tmp.root))
        assertTrue(r.file.readBytes().copyOf(5).decodeToString() == "%PDF-")
        assertTrue(r.file.length() > 1000)
        println("word-to-pdf: ${r.fileName} ${r.file.length()} bytes")
    }

    @Test fun ocr() {
        val r = ok(client.run(ToolCatalog.byId("ocr-pdf")!!, listOf(upload("scanned.pdf", "application/pdf")),
            mapOf("languages" to "por"), tmp.root))
        assertTrue(r.file.readBytes().copyOf(5).decodeToString() == "%PDF-")
        // the searchable PDF carries a text layer (fonts) the scanned one lacked
        assertTrue("no text layer", r.file.readText(Charsets.ISO_8859_1).contains("/Font"))
        println("ocr: ${r.fileName} ${r.file.length()} bytes")
    }

    @Test fun errorsComeBackAsCodes() {
        // unlock-pdf runs on the device in the app, so its catalog entry has no fields: the server
        // still requires a password and answers with its JSON error code
        val r = client.run(ToolCatalog.byId("unlock-pdf")!!, listOf(upload("sample.pdf", "application/pdf")), emptyMap(), tmp.root)
        println("unlock without password: $r")
        assertEquals(ApiError.MISSING_FIELD, (r as ApiResult.Failure).error)
    }
}
