package com.iloveyoupdf.app.relaysend

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** The relay session to send to: its code and the servers that may hold it, tried in order. */
data class RelayTarget(val servers: List<String>, val code: String)

/**
 * Reads what the user scanned or typed on "Enviar para o computador": the link of the site's QR
 * (`https://iloveyoupdf.org/pt/send/abcdefgh23`, as PhoneRelay.tsx builds it) or the bare
 * 10-character code. A link is followed only to a known server ([trusted]), so a QR from
 * anywhere can't make the app upload a file to a stranger's host; a code goes to [servers].
 */
object RelayLink {
    const val OFFICIAL = "https://iloveyoupdf.org"
    private val CODE = Regex("^[a-z2-9]{10}$") // same rule as web/src/lib/relay/store.ts isCode
    /** Hosts the app may reach over plain http (network_security_config.xml allows only this one). */
    val CLEARTEXT_HOSTS = setOf("38.49.216.109")

    fun isCode(code: String) = CODE.matches(code)

    /** "ABCD-EFGH 23" → "abcdefgh23" (people read the code aloud or type it with separators). */
    fun normalizeCode(raw: String): String = raw.trim().lowercase().filterNot { it == '-' || it.isWhitespace() }

    /** `scheme://host[:port]` of [url], or null. */
    fun origin(url: String): String? {
        val u = url.trim().toHttpUrlOrNull() ?: return null
        val default = (u.scheme == "https" && u.port == 443) || (u.scheme == "http" && u.port == 80)
        return "${u.scheme}://${u.host}" + if (default) "" else ":${u.port}"
    }

    /** Whether a link to [origin] may be followed, given the [servers] the app is configured with. */
    fun trusted(origin: String, servers: List<String>): Boolean {
        val u = origin.toHttpUrlOrNull() ?: return false
        if (u.scheme == "http" && u.host !in CLEARTEXT_HOSTS) return false
        val official = setOf("iloveyoupdf.org", "www.iloveyoupdf.org")
        return u.host in official || servers.any { s -> origin(s) == origin }
    }

    fun parse(raw: String, servers: List<String>): RelayTarget? {
        val text = raw.trim()
        if (text.isEmpty()) return null
        val asCode = normalizeCode(text)
        if (isCode(asCode)) return RelayTarget(servers.distinct(), asCode)
        val u = text.toHttpUrlOrNull() ?: return null
        val segs = u.pathSegments.filter { it.isNotEmpty() }
        val i = segs.indexOf("send")
        // /send/{code} or /{locale}/send/{code}, nothing after
        if (i < 0 || i > 1 || i + 2 != segs.size) return null
        val code = segs[i + 1]
        if (!isCode(code)) return null
        val o = origin(text) ?: return null
        if (!trusted(o, servers)) return null
        return RelayTarget(listOf(o), code)
    }
}
