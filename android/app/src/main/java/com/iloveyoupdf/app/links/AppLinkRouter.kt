package com.iloveyoupdf.app.links

import com.iloveyoupdf.app.tools.Runner
import com.iloveyoupdf.app.tools.ToolCatalog

/** Where an incoming link leads: a nav route (null = home) and the app language it asks for. */
data class AppLink(val route: String?, val locale: String?)

/**
 * Android App Links: `https://iloveyoupdf.org/<locale>/<tool>` opens the same tool in the app,
 * in the link's language when the app has it (pt-BR, es, en). The old `iloveyoupdf://<host>`
 * launcher shortcuts and `iloveyoupdf://tool/<id>` are handled here too.
 *
 * Pure Kotlin (no android.net.Uri) so it runs in plain unit tests.
 */
object AppLinkRouter {
    const val HOST = "iloveyoupdf.org"
    val HOSTS = setOf(HOST, "www.$HOST")

    /** Route of the in-app screen for a tool, the same rule as the Tools tab. */
    private const val REMOTE_TOOL_BASE = "remote_tool"

    fun routeFor(toolId: String): String? {
        val tool = ToolCatalog.byId(toolId) ?: return null
        val runner = tool.runner
        return if (runner is Runner.Local) runner.route else "$REMOTE_TOOL_BASE/${tool.id}"
    }

    /** App language for a site locale (`pt-BR`, `pt`, `es`, `es-419`, `en-US`…), or null. */
    fun appLocale(siteLocale: String?): String? = when (siteLocale?.lowercase()?.substringBefore('-')?.substringBefore('_')) {
        "pt" -> "pt-BR"
        "es" -> "es"
        "en" -> "en"
        else -> null
    }

    private val legacyHosts = mapOf(
        "open" to ToolCatalog.Routes.VIEWER,
        "merge" to ToolCatalog.Routes.MERGE,
        "compress" to ToolCatalog.Routes.COMPRESS,
        "create" to "create_pdf",
        "scan" to ToolCatalog.Routes.SCAN,
        "sign" to ToolCatalog.Routes.SIGN,
        "history" to "history",
    )

    /** Null when the link is not ours (another site, a file URI…). */
    fun parse(scheme: String?, host: String?, path: String?): AppLink? {
        val segments = path.orEmpty().split('/').filter { it.isNotBlank() }
        return when (scheme?.lowercase()) {
            "https", "http" -> {
                if ((host ?: return null).lowercase() !in HOSTS) return null
                when (segments.size) {
                    0 -> AppLink(null, null)
                    1 -> {
                        val only = segments[0]
                        val route = routeFor(only)
                        if (route != null) AppLink(route, null) else AppLink(null, appLocale(only))
                    }
                    else -> AppLink(routeFor(segments[1]), appLocale(segments[0]))
                }
            }
            "iloveyoupdf" -> when (host?.lowercase()) {
                "tool" -> AppLink(segments.firstOrNull()?.let(::routeFor), null)
                else -> AppLink(legacyHosts[host?.lowercase()], null)
            }
            else -> null
        }
    }
}
