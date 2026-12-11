package com.iloveyoupdf.app.photo

import com.iloveyoupdf.app.api.ApiClient
import com.iloveyoupdf.app.api.ApiError
import com.kyant.ocrcore.OcrWord
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class PhotoTextTest {
    private val server = MockWebServer().apply { start() }
    private val dir: File = Files.createTempDirectory("tr").toFile()
    private val client = ApiClient(server.url("/").toString().trimEnd('/'))

    @After fun stop() = server.shutdown()

    @Test fun wordsBecomeLinesInReadingOrder() {
        val words = listOf(
            OcrWord("mundo", 0.4f, 0.10f, 0.6f, 0.14f),
            OcrWord("Olá", 0.1f, 0.11f, 0.3f, 0.15f),
            OcrWord("segunda", 0.1f, 0.30f, 0.4f, 0.34f),
            OcrWord("linha", 0.45f, 0.31f, 0.7f, 0.35f),
            OcrWord(" ", 0.8f, 0.31f, 0.9f, 0.35f),
        )
        assertEquals("Olá mundo\nsegunda linha", OcrText.lines(words))
    }

    @Test fun missingEndpointMeansComingSoon() {
        server.enqueue(MockResponse().setResponseCode(404).setBody("""{"error":"unknown_tool"}"""))
        assertEquals(TranslateOutcome.ComingSoon, TranslateApi.translate(client, "Olá", "en", dir))
        val req = server.takeRequest()
        assertEquals("/api/translate-text", req.path)
        assertTrue(req.getHeader("Content-Type")!!.startsWith("application/json"))
        assertEquals("""{"text":"Olá","source":"auto","target":"en"}""", req.body.readUtf8())
    }

    @Test fun jsonAndPlainTextAnswers() {
        server.enqueue(MockResponse().setBody("""{"text":"Hello"}""").setHeader("Content-Type", "application/json"))
        assertEquals(TranslateOutcome.Translated("Hello"), TranslateApi.translate(client, "Olá", "en", dir))
        server.enqueue(MockResponse().setBody("""{"translatedText":"Hola"}""").setHeader("Content-Type", "application/json; charset=utf-8"))
        assertEquals(TranslateOutcome.Translated("Hola"), TranslateApi.translate(client, "Olá", "es", dir))
        server.enqueue(MockResponse().setBody("Bonjour\n").setHeader("Content-Type", "text/plain"))
        assertEquals(TranslateOutcome.Translated("Bonjour"), TranslateApi.translate(client, "Olá", "pt", dir))
    }

    @Test fun otherErrorsAreFailures() {
        server.enqueue(MockResponse().setResponseCode(503).setBody("""{"error":"unavailable"}"""))
        assertEquals(TranslateOutcome.Failed(ApiError.UNAVAILABLE), TranslateApi.translate(client, "x", "en", dir))
    }

    @Test fun targetsAreTheServersLanguages() = assertEquals(listOf("pt", "en", "es"), TranslateApi.TARGETS)
}
