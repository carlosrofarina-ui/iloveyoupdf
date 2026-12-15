package com.iloveyoupdf.app.relaysend

import com.iloveyoupdf.app.api.UploadFile
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class RelaySendTest {
    private val servers = listOf(RelayLink.OFFICIAL, "http://38.49.216.109:3080")

    // ── link / code ──

    @Test fun readsTheSiteQrLink() {
        val t = RelayLink.parse("https://iloveyoupdf.org/pt/send/abcdefgh23", servers)!!
        assertEquals("abcdefgh23", t.code)
        assertEquals(listOf("https://iloveyoupdf.org"), t.servers)
    }

    @Test fun readsTheLinkOfTheCurrentServerAndWithoutLocale() {
        assertEquals(listOf("http://38.49.216.109:3080"), RelayLink.parse("http://38.49.216.109:3080/es/send/mnpqrstu45", servers)!!.servers)
        assertEquals("mnpqrstu45", RelayLink.parse("https://www.iloveyoupdf.org/send/mnpqrstu45", servers)!!.code)
    }

    @Test fun aBareCodeGoesToEveryConfiguredServer() {
        val t = RelayLink.parse("  ABCD-EFGH 23 ", servers)!!
        assertEquals("abcdefgh23", t.code)
        assertEquals(servers, t.servers)
    }

    @Test fun refusesUnknownHostsPlainHttpAndBadCodes() {
        assertNull(RelayLink.parse("https://evil.example/pt/send/abcdefgh23", servers))
        assertNull(RelayLink.parse("http://iloveyoupdf.org/pt/send/abcdefgh23", servers)) // no TLS
        assertNull(RelayLink.parse("https://iloveyoupdf.org/pt/send/ABC", servers))
        assertNull(RelayLink.parse("https://iloveyoupdf.org/pt/send/abcdefgh10", servers)) // 0/1 aren't in the alphabet
        assertNull(RelayLink.parse("https://iloveyoupdf.org/pt/send/abcdefgh23/extra", servers))
        assertNull(RelayLink.parse("https://iloveyoupdf.org/a/b/send/abcdefgh23", servers))
        assertNull(RelayLink.parse("", servers))
        assertNull(RelayLink.parse("olá", servers))
    }

    @Test fun aCustomServerIsTrustedWhenConfigured() {
        val custom = listOf("https://pdf.example.com")
        assertTrue(RelayLink.parse("https://pdf.example.com/en/send/abcdefgh23", custom) != null)
    }

    @Test fun originDropsDefaultPorts() {
        assertEquals("https://iloveyoupdf.org", RelayLink.origin("https://iloveyoupdf.org:443/x"))
        assertEquals("http://38.49.216.109:3080", RelayLink.origin("http://38.49.216.109:3080/"))
    }

    // ── upload ──

    private lateinit var server: MockWebServer
    @Before fun up() { server = MockWebServer().apply { start() } }
    @After fun down() = server.shutdown()

    private fun base() = server.url("/").toString().trimEnd('/')
    private fun file(name: String = "contrato.pdf", mime: String = "application/pdf", bytes: ByteArray = "%PDF-1.4".toByteArray()) =
        UploadFile(name, mime, bytes.size.toLong()) { bytes.inputStream() }

    @Test fun uploadsEachFileAsMultipartFieldFile() {
        server.enqueue(MockResponse().setBody("""{"expiresAt":1,"files":[]}"""))
        server.enqueue(MockResponse().setResponseCode(201).setBody("""{"id":"x"}"""))
        server.enqueue(MockResponse().setResponseCode(201).setBody("""{"id":"y"}"""))
        var sent = 0
        val r = RelaySender().send(RelayTarget(listOf(base()), "abcdefgh23"), listOf(file(), file("foto.jpg", "image/jpeg")), { sent = it })
        assertEquals(SendResult.Sent(2), r)
        assertEquals(2, sent)
        assertEquals("GET", server.takeRequest().method)
        val post = server.takeRequest()
        assertEquals("POST", post.method)
        assertEquals("/api/relay/abcdefgh23", post.path)
        val body = post.body.readUtf8()
        assertTrue(body.contains("name=\"file\"; filename=\"contrato.pdf\""))
        assertTrue(body.contains("%PDF-1.4"))
    }

    @Test fun triesTheNextServerWhenTheFirstDoesNotKnowTheCode() {
        val other = MockWebServer().apply { start() }
        try {
            server.enqueue(MockResponse().setResponseCode(404))
            other.enqueue(MockResponse().setBody("""{"files":[]}"""))
            other.enqueue(MockResponse().setResponseCode(201))
            val r = RelaySender().send(RelayTarget(listOf(base(), other.url("/").toString()), "abcdefgh23"), listOf(file()))
            assertEquals(SendResult.Sent(1), r)
            assertEquals(2, other.requestCount)
        } finally { other.shutdown() }
    }

    @Test fun expiredSessionIsNotFound() {
        server.enqueue(MockResponse().setResponseCode(404))
        assertEquals(SendResult.NotFound, RelaySender().send(RelayTarget(listOf(base()), "abcdefgh23"), listOf(file())))
    }

    @Test fun serverLimitsMapToResults() {
        for ((code, expected) in listOf(413 to SendResult.TooLarge("contrato.pdf"), 415 to SendResult.BadType("contrato.pdf"), 400 to SendResult.TooManyFiles, 503 to SendResult.Busy)) {
            server.enqueue(MockResponse().setBody("{}"))
            server.enqueue(MockResponse().setResponseCode(code))
            assertEquals(expected, RelaySender().send(RelayTarget(listOf(base()), "abcdefgh23"), listOf(file())))
        }
    }

    @Test fun refusesTypesTheRelayRejectsBeforeUploading() {
        val r = RelaySender().send(RelayTarget(listOf(base()), "abcdefgh23"), listOf(file("nota.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")))
        assertEquals(SendResult.BadType("nota.docx"), r)
        assertEquals(0, server.requestCount)
    }

    @Test fun unreachableServerIsANetworkError() {
        val gone = base()
        server.shutdown()
        assertEquals(SendResult.Network, RelaySender().send(RelayTarget(listOf(gone), "abcdefgh23"), listOf(file())))
    }

    @Test fun namesAreMadeSafe() {
        assertEquals("a_b_c.pdf", RelaySender.safeName("a/b\\c.pdf"))
        assertEquals("arquivo", RelaySender.safeName(""))
    }
}
