package com.iloveyoupdf.app.api

import android.content.Context
import com.chethan616.clearpdf.BuildConfig

/** The API base URL: the user's choice (Settings), else the build's (BuildConfig.API_BASE_URL). */
object ApiSettings {
    private const val PREFS = "iloveyoupdf_api"
    private const val KEY_BASE_URL = "base_url"

    val defaultBaseUrl: String get() = BuildConfig.API_BASE_URL

    fun baseUrl(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_BASE_URL, null)
            ?.let(ApiClient::normalizeBaseUrl) ?: defaultBaseUrl

    /** Saves [url] if valid (empty resets to the default). Returns false for an invalid URL. */
    fun setBaseUrl(context: Context, url: String): Boolean {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (url.isBlank()) {
            prefs.edit().remove(KEY_BASE_URL).apply()
            return true
        }
        val normalized = ApiClient.normalizeBaseUrl(url) ?: return false
        prefs.edit().putString(KEY_BASE_URL, normalized).apply()
        return true
    }

    fun client(context: Context): ApiClient = ApiClient(baseUrl(context))
}
