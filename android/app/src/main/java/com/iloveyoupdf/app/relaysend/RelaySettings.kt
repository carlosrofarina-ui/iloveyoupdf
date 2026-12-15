package com.iloveyoupdf.app.relaysend

import android.content.Context
import com.iloveyoupdf.app.api.ApiClient
import com.iloveyoupdf.app.api.ApiSettings

/**
 * Servers "Enviar para o computador" may use: the user's choice (default the official
 * https://iloveyoupdf.org), then the API server chosen in Settings / set at build time (today
 * http://38.49.216.109:3080, the one plain-http host the network config allows).
 */
object RelaySettings {
    private const val PREFS = "iloveyoupdf_relay"
    private const val KEY = "server"

    fun primary(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            ?.let(ApiClient::normalizeBaseUrl) ?: RelayLink.OFFICIAL

    fun servers(context: Context): List<String> =
        servers(primary(context), ApiSettings.baseUrl(context), ApiSettings.defaultBaseUrl)

    fun servers(vararg candidates: String): List<String> =
        candidates.mapNotNull { ApiClient.normalizeBaseUrl(it) }.distinct()

    /** Saves [url] when valid; blank goes back to the official site. */
    fun setPrimary(context: Context, url: String): Boolean {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (url.isBlank()) { prefs.edit().remove(KEY).apply(); return true }
        val n = ApiClient.normalizeBaseUrl(url) ?: return false
        prefs.edit().putString(KEY, n).apply()
        return true
    }
}
