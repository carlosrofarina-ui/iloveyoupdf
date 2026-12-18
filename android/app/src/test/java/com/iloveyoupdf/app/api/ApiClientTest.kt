package com.iloveyoupdf.app.api

import com.iloveyoupdf.app.tools.ToolCatalog
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ApiClientTest {
    @get:Rule val tmp = TemporaryFolder()
    private lateinit var server: MockWebServer
    private lateinit var client: ApiClient

    @Before fun setUp() {
        server = MockWebServer().apply { start() }
        client = ApiClient(server.url("/").toString())
    }

    @After fun tearDown() = server.shutdown()

    private fun file(name: String, bytes: ByteArray = "%PDF-1.4 test".toByteArray(), mime: String = "application/pdf") =
        UploadFile(name, mime, bytes.size.toLong()) { bytes.inputStream() }

    @Test fun `posts multipart to api tools with files and fields, saves the result`() {
        server.enqueue(MockResponse().setBody("%PDF-result")
            .setHeader("Content-Type", "application/pdf")
            .setHeader("Content-Disposition", "attachment; filename=\"documento_ocr.pdf\""))
        val tool = ToolCatalog.byId("ocr-pdf")!!
        var lastSent = 0L; var total = 0L
        val res = client.run(tool, listOf(file("a.pdf")), mapOf("languages" to "eng"), tmp.root) { s, t -> lastSent = s; total = t }

        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/tools/ocr-pdf", req.path)
        assertTrue(req.getHeader("Content-Type")!!.startsWith("multipart/form-data"))
        val body = req.body.readUtf8()
        assertTrue(body.contains("name=\"fileInput\"; filename=\"a.pdf\""))
        assertTrue(body.contains("name=\"languages\"\r\nContent-Length: 3\r\n\r\neng") || body.contains("name=\"languages\"\r\n\r\neng"))
        res as ApiResult.Success
        assertEquals("documento_ocr.pdf", res.fileName)
        assertEquals("application/pdf", res.mime)
        assertEquals("%PDF-result", res.file.readText())
        assertEquals(total, lastSent)
        assertTrue(total > 0)
    }

    @Test fun `repeats fileInput for several files and sends defaults`() {
        server.enqueue(MockResponse().setBody("ok"))
        client.run(ToolCatalog.byId("merge-pdf")!!, listOf(file("1.pdf"), file("2.pdf")), emptyMap(), tmp.root)
        val body = server.takeRequest().body.readUtf8()
        assertEquals(2, Regex("name=\"fileInput\"").findAll(body).count())

        server.enqueue(MockResponse().setBody("ok"))
        client.run(ToolCatalog.byId("rotate-pdf")!!, listOf(file("1.pdf")), emptyMap(), tmp.root)
        assertTrue(server.takeRequest().body.readUtf8().contains("name=\"angle\"\r\nContent-Length: 2\r\n\r\n90"))
    }

    @Test fun `sign sends the drawn signature as imageFile`() {
        server.enqueue(MockResponse().setBody("ok"))
        val png = file("signature.png", byteArrayOf(1, 2, 3), "image/png")
        client.run(ToolCatalog.byId("sign-pdf")!!, listOf(file("a.pdf")), emptyMap(), tmp.root, extraImage = png)
        val body = server.takeRequest().body.readUtf8()
        assertTrue(body.contains("name=\"imageFile\"; filename=\"signature.png\""))
    }

    @Test fun `maps the API's error codes`() {
        server.enqueue(MockResponse().setResponseCode(502).setBody("{\"error\":\"bad_type\"}"))
        val r1 = client.run(ToolCatalog.byId("repair-pdf")!!, listOf(file("a.pdf")), emptyMap(), tmp.root)
        assertEquals(ApiResult.Failure(ApiError.BAD_TYPE, 502), r1)

        server.enqueue(MockResponse().setResponseCode(422).setBody("{\"error\":\"no_tables\"}"))
        val r2 = client.run(ToolCatalog.byId("pdf-to-excel")!!, listOf(file("a.pdf")), emptyMap(), tmp.root)
        assertEquals(ApiError.NO_TABLES, (r2 as ApiResult.Failure).error)

        server.enqueue(MockResponse().setResponseCode(422).setBody("""{"error":"msg_missing_date"}"""))
        val msg = client.run(ToolCatalog.byId("eml-to-pdf")!!, listOf(file("mail.MSG")), emptyMap(), tmp.root)
        assertEquals(ApiResult.Failure(ApiError.MSG_MISSING_DATE, 422), msg)

        server.enqueue(MockResponse().setResponseCode(503).setBody("<html>down</html>"))
        val r3 = client.run(ToolCatalog.byId("repair-pdf")!!, listOf(file("a.pdf")), emptyMap(), tmp.root)
        assertEquals(ApiError.UNAVAILABLE, (r3 as ApiResult.Failure).error)
    }

    @Test fun `network failure is reported, not thrown`() {
        server.shutdown()
        val r = client.run(ToolCatalog.byId("repair-pdf")!!, listOf(file("a.pdf")), emptyMap(), tmp.root)
        assertEquals(ApiError.NETWORK, (r as ApiResult.Failure).error)
    }

    @Test fun `validates before uploading`() {
        fun expect(err: ApiError, block: () -> Unit) {
            try { block(); fail("expected $err") } catch (e: ValidationException) { assertEquals(err, e.error) }
        }
        val wm = ToolCatalog.byId("watermark")!!
        expect(ApiError.MISSING_FIELD) { client.buildBody(wm, listOf(file("a.pdf")), emptyMap()) }
        expect(ApiError.NO_FILE) { client.buildBody(ToolCatalog.byId("merge-pdf")!!, listOf(file("a.pdf")), emptyMap()) }
        expect(ApiError.TOO_MANY_FILES) { client.buildBody(ToolCatalog.byId("repair-pdf")!!, listOf(file("a"), file("b")), emptyMap()) }
        expect(ApiError.BAD_REQUEST) { client.buildBody(ToolCatalog.byId("rotate-pdf")!!, listOf(file("a")), mapOf("angle" to "45")) }
        expect(ApiError.BAD_REQUEST) { client.buildBody(wm, listOf(file("a")), mapOf("watermarkText" to "x", "fontSize" to "abc")) }
        val ok = client.buildBody(wm, listOf(file("a.pdf")), mapOf("watermarkText" to "CONFIDENCIAL"))
        val buf = Buffer().also { ok.writeTo(it) }
        assertTrue(buf.readUtf8().contains("CONFIDENCIAL"))
    }

    @Test fun `base url and content disposition helpers`() {
        assertEquals("http://38.49.216.109:3080", ApiClient.normalizeBaseUrl(" http://38.49.216.109:3080/ "))
        assertEquals("https://iloveyoupdf.com", ApiClient.normalizeBaseUrl("https://iloveyoupdf.com"))
        assertNull(ApiClient.normalizeBaseUrl("ftp://x"))
        assertNull(ApiClient.normalizeBaseUrl("not a url"))
        assertEquals("http://h:1/api/tools/merge-pdf", ApiClient("http://h:1/").toolUrl("merge-pdf"))
        assertEquals("a b.pdf", ApiClient.fileNameFrom("attachment; filename*=UTF-8''a%20b.pdf"))
        assertEquals("x.pdf", ApiClient.fileNameFrom("attachment; filename=\"x.pdf\""))
        assertEquals("y.zip", ApiClient.fileNameFrom("attachment; filename=y.zip"))
        assertNull(ApiClient.fileNameFrom(null))
        assertEquals("a_b.pdf", ApiClient.safeName("a/b.pdf"))
    }
}
