package com.iloveyoupdf.app.relaysend

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class LiveScanTest {
    private val servers = listOf(RelayLink.OFFICIAL, "http://38.49.216.109:3080")
    private val secret = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCde"

    // ── link ──

    @Test fun readsTheLiveQr() {
        val t = LiveLink.parse("https://iloveyoupdf.org/pt-BR/live/abcdefgh23#$secret", servers)!!
        assertEquals(LiveTarget("https://iloveyoupdf.org", "abcdefgh23", secret), t)
        assertEquals("http://38.49.216.109:3080", LiveLink.parse("http://38.49.216.109:3080/live/abcdefgh23#$secret", servers)!!.origin)
    }

    @Test fun refusesStrangersMissingSecretAndRelayLinks() {
        assertNull(LiveLink.parse("https://evil.example/pt-BR/live/abcdefgh23#$secret", servers))
        assertNull(LiveLink.parse("http://iloveyoupdf.org/pt-BR/live/abcdefgh23#$secret", servers))
        assertNull(LiveLink.parse("https://iloveyoupdf.org/pt-BR/live/abcdefgh23", servers))
        assertNull(LiveLink.parse("https://iloveyoupdf.org/pt-BR/live/abcdefgh23#short", servers))
        assertNull(LiveLink.parse("https://iloveyoupdf.org/pt-BR/send/abcdefgh23", servers))
        assertNull(LiveLink.parse("abcdefgh23", servers))
    }

    // ── HTTP ──

    private lateinit var server: MockWebServer
    @Before fun up() { server = MockWebServer(); server.start() }
    @After fun down() = server.shutdown()
    private fun target() = LiveTarget(server.url("/").toString().trimEnd('/'), "abcdefgh23", secret)

    @Test fun uploadsTheRawJpegWithSecretAndKey() {
        server.enqueue(MockResponse().setResponseCode(201))
        val r = LiveSender(target()).send(byteArrayOf(1, 2, 3), "k-1")
        assertEquals(LiveResult.Sent, r)
        val req = server.takeRequest()
        assertEquals("/api/live/abcdefgh23/pages", req.path)
        assertEquals(secret, req.getHeader("X-Live-Secret"))
        assertEquals("k-1", req.getHeader("X-Page-Key"))
        assertEquals("image/jpeg", req.getHeader("Content-Type"))
        assertEquals(3L, req.bodySize)
    }

    @Test fun mapsStatuses() {
        assertEquals(LiveResult.Sent, LiveSender.classify(200)) // duplicate: already there
        assertEquals(LiveResult.Ended, LiveSender.classify(404))
        assertEquals(LiveResult.Ended, LiveSender.classify(403))
        assertEquals(LiveResult.Retry, LiveSender.classify(0))
        assertEquals(LiveResult.Retry, LiveSender.classify(503))
        assertEquals(LiveResult.Retry, LiveSender.classify(429))
        assertEquals(LiveResult.Rejected(413), LiveSender.classify(413))
    }

    @Test fun pingsWithProgressAndNoticesTheEnd() {
        server.enqueue(MockResponse().setResponseCode(200))
        server.enqueue(MockResponse().setResponseCode(404))
        val s = LiveSender(target())
        assertEquals(true, s.ping(1, 3))
        assertEquals("{\"n\":1,\"total\":3}", server.takeRequest().body.readUtf8())
        assertEquals(false, s.ping())
    }

    @Test fun unreachableServerIsNotTheEnd() {
        val t = target()
        server.shutdown()
        assertNull(LiveSender(t).check())
        assertEquals(LiveResult.Retry, LiveSender(t).send(byteArrayOf(1), "k"))
    }

    // ── queue ──

    @Test fun queueSendsInOrderAndRetriesTheSamePage() {
        val outcomes = ArrayDeque(listOf(LiveResult.Retry, LiveResult.Retry, LiveResult.Sent, LiveResult.Sent))
        val seen = mutableListOf<String>()
        val q = LiveQueue { p -> seen += p.key; outcomes.removeFirst() }
        q.add(LivePage(byteArrayOf(1), "a"))
        q.add(LivePage(byteArrayOf(2), "b"))
        assertEquals(LiveQueue.Step.Wait(1000), q.step())
        assertEquals(LiveQueue.Step.Wait(2000), q.step())
        assertEquals(LiveQueue.Step.Progress, q.step())
        assertEquals(LiveQueue.Step.Progress, q.step())
        assertEquals(LiveQueue.Step.Idle, q.step())
        assertEquals(listOf("a", "a", "a", "b"), seen)
        assertEquals(2, q.sent)
        assertEquals(2, q.batchSent)
    }

    @Test fun queueSkipsRejectedAndStopsWhenEnded() {
        val outcomes = ArrayDeque(listOf(LiveResult.Rejected(413), LiveResult.Ended))
        val q = LiveQueue { outcomes.removeFirst() }
        q.add(LivePage(byteArrayOf(1)))
        q.add(LivePage(byteArrayOf(2)))
        q.add(LivePage(byteArrayOf(3)))
        assertEquals(LiveQueue.Step.Progress, q.step())
        assertEquals(1, q.failed)
        assertEquals(LiveQueue.Step.Stop, q.step())
        assertTrue(q.ended)
        assertEquals(LiveQueue.Step.Stop, q.step())
        assertEquals(2, q.pending())
    }

    @Test fun backoffIsCapped() {
        assertEquals(listOf(1000L, 2000L, 4000L, 8000L, 15000L, 15000L), listOf(0, 1, 2, 3, 4, 10).map(LiveQueue::backoff))
        assertFalse(LivePage(byteArrayOf(1)).key == LivePage(byteArrayOf(1)).key)
    }
}
