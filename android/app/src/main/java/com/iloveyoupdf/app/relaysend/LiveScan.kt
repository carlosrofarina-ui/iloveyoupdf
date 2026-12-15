package com.iloveyoupdf.app.relaysend

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

/** A live-scan session on the computer: where it lives, its code and the phone's secret. */
data class LiveTarget(val origin: String, val code: String, val secret: String)

/**
 * Reads the QR of the site's "Escanear com o celular" (LiveScan.tsx):
 * `https://iloveyoupdf.org/pt-BR/live/abcdefgh23#<43-char secret>`. Same host rules as [RelayLink]:
 * only the official site or a configured server, https (or the one allowed plain-http host).
 */
object LiveLink {
    private val SECRET = Regex("^[A-Za-z0-9_-]{43}$") // web/src/lib/live/store.ts isToken

    fun parse(raw: String, servers: List<String>): LiveTarget? {
        val text = raw.trim()
        val u = text.toHttpUrlOrNull() ?: return null
        val segs = u.pathSegments.filter { it.isNotEmpty() }
        val i = segs.indexOf("live")
        if (i < 0 || i > 1 || i + 2 != segs.size) return null
        val code = segs[i + 1]
        val secret = u.fragment ?: return null
        if (!RelayLink.isCode(code) || !SECRET.matches(secret)) return null
        val o = RelayLink.origin(text) ?: return null
        if (!RelayLink.trusted(o, servers)) return null
        return LiveTarget(o, code, secret)
    }
}

/** What happened to one upload. */
sealed interface LiveResult {
    data object Sent : LiveResult
    /** Network down, server busy (5xx) or rate limited: send the same page again later. */
    data object Retry : LiveResult
    /** The computer closed the session or it expired: stop. */
    data object Ended : LiveResult
    /** The server will never take this page (too large, limit reached…): skip it. */
    data class Rejected(val status: Int) : LiveResult
}

/**
 * HTTP side of live scan, the same contract as the site's phone page (LivePhone.tsx):
 * `POST {origin}/api/live/{code}/pages` with the raw JPEG, `X-Live-Secret` and `X-Page-Key`
 * (the server ignores a page it already has, so a resend after a dropped connection is safe);
 * `POST …/ping` every ~10 s for "celular conectado" / "enviando 2/3"; `GET …` to check the session.
 */
class LiveSender(private val target: LiveTarget, private val http: OkHttpClient = defaultHttp()) {
    private val base = "${target.origin.trimEnd('/')}/api/live/${target.code}"

    /** true: alive; false: gone/forbidden; null: couldn't reach the server. */
    fun check(): Boolean? = call(Request.Builder().url(base).get()).let { if (it == 0) null else it in 200..299 }

    fun send(jpeg: ByteArray, key: String): LiveResult {
        val req = Request.Builder().url("$base/pages").header("X-Page-Key", key).post(jpeg.toRequestBody(JPEG))
        return classify(call(req))
    }

    /** Heartbeat; [n]/[total] while a batch is going out. Returns false once the session is over. */
    fun ping(n: Int? = null, total: Int? = null): Boolean? {
        val body = if (n != null && total != null) "{\"n\":$n,\"total\":$total}" else "{}"
        val s = call(Request.Builder().url("$base/ping").post(body.toRequestBody(JSON)))
        return when (s) { 0 -> null; 403, 404 -> false; else -> true }
    }

    private fun call(b: Request.Builder): Int = try {
        http.newCall(b.header("X-Live-Secret", target.secret).build()).execute().use { it.code }
    } catch (_: IOException) {
        0
    } catch (_: IllegalArgumentException) {
        0
    }

    companion object {
        private val JPEG = "image/jpeg".toMediaType()
        private val JSON = "application/json".toMediaType()

        fun classify(status: Int): LiveResult = when (status) {
            200, 201 -> LiveResult.Sent
            403, 404 -> LiveResult.Ended
            0, 408, 429 -> LiveResult.Retry
            in 500..599 -> LiveResult.Retry
            else -> LiveResult.Rejected(status)
        }

        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build()
    }
}

/** One page waiting to go: the key stays the same across retries. */
data class LivePage(val jpeg: ByteArray, val key: String = "a-" + UUID.randomUUID().toString().replace("-", "").take(24)) {
    override fun equals(other: Any?) = other is LivePage && other.key == key
    override fun hashCode() = key.hashCode()
}

/**
 * Ordered send queue. [step] tries the head once and tells the caller what to do next, so the
 * retry timing (backoff, "online again") stays in the ViewModel and this stays testable.
 */
class LiveQueue(private val send: (LivePage) -> LiveResult) {
    private val pages = ArrayDeque<LivePage>()
    var sent = 0; private set
    var failed = 0; private set
    var ended = false; private set
    var attempt = 0; private set
    /** Pages sent since the queue was last empty (for "2 of 3"). */
    var batchSent = 0; private set

    @Synchronized fun add(page: LivePage) {
        if (pages.isEmpty()) batchSent = 0
        pages.addLast(page)
    }

    @Synchronized fun pending() = pages.size

    sealed interface Step {
        data object Idle : Step
        data object Progress : Step
        data class Wait(val millis: Long) : Step
        data object Stop : Step
    }

    fun step(): Step {
        val head = synchronized(this) { if (ended) return Step.Stop; pages.firstOrNull() } ?: return Step.Idle
        val r = send(head)
        synchronized(this) {
            when (r) {
                LiveResult.Sent -> { pages.removeFirst(); sent++; batchSent++; attempt = 0 }
                is LiveResult.Rejected -> { pages.removeFirst(); failed++; attempt = 0 }
                LiveResult.Ended -> { ended = true; return Step.Stop }
                LiveResult.Retry -> return Step.Wait(backoff(attempt++))
            }
        }
        return Step.Progress
    }

    companion object {
        fun backoff(attempt: Int): Long = minOf(15_000L, 1000L shl minOf(attempt, 4))
    }
}
