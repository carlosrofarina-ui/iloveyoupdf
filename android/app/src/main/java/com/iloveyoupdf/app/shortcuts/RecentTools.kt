package com.iloveyoupdf.app.shortcuts

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.tools.Runner
import com.iloveyoupdf.app.tools.ToolCatalog

/**
 * The last tools used (newest first, max [MAX]), published as dynamic launcher shortcuts next to
 * the static ones in res/xml/shortcuts.xml. Each opens `iloveyoupdf://tool/<id>` (AppLinkRouter).
 */
object RecentTools {
    const val MAX = 3
    private const val PREFS = "recent_tools"
    private const val KEY = "ids"
    private const val REMOTE_BASE = "remote_tool/"

    /** Pure: [id] moves to the front, duplicates go, the list keeps [max] entries. */
    fun push(current: List<String>, id: String, max: Int = MAX): List<String> =
        (listOf(id) + current.filter { it != id }).take(max)

    /** Pure: the tool id behind a nav route (`remote_tool/<id>` or a local tool's screen), or null. */
    fun toolIdForRoute(route: String?, toolIdArg: String? = null): String? {
        route ?: return null
        if (route.startsWith(REMOTE_BASE)) {
            val id = toolIdArg ?: route.removePrefix(REMOTE_BASE)
            return ToolCatalog.byId(id)?.id
        }
        return ToolCatalog.tools.firstOrNull { (it.runner as? Runner.Local)?.route == route }?.id
    }

    fun load(context: Context): List<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "").orEmpty()
            .split(',').filter { it.isNotBlank() && ToolCatalog.byId(it) != null }

    /** Records [toolId] as used and refreshes the dynamic shortcuts. */
    fun record(context: Context, toolId: String) {
        val before = load(context)
        val after = push(before, toolId)
        if (after == before) return
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, after.joinToString(",")).apply()
        publish(context, after)
        runCatching { ShortcutManagerCompat.reportShortcutUsed(context, "recent_$toolId") }
    }

    /** Pure: how many dynamic shortcuts fit next to [staticCount] under the launcher's [limit]. */
    fun slots(limit: Int, staticCount: Int, max: Int = MAX): Int = (limit - staticCount).coerceIn(0, max)

    private fun publish(context: Context, ids: List<String>) {
        runCatching {
            val limit = ShortcutManagerCompat.getMaxShortcutCountPerActivity(context)
            val statics = ShortcutManagerCompat.getShortcuts(context, ShortcutManagerCompat.FLAG_MATCH_MANIFEST).size
            val shortcuts = ids.take(slots(limit, statics)).mapIndexed { rank, id ->
                val label = com.iloveyoupdf.app.ui.toolNameFor(context, id)
                ShortcutInfoCompat.Builder(context, "recent_$id")
                    .setShortLabel(label)
                    .setLongLabel(label)
                    .setRank(rank)
                    .setIcon(IconCompat.createWithResource(context, R.drawable.ic_shortcut_open))
                    .setIntent(
                        Intent(Intent.ACTION_VIEW, Uri.parse("iloveyoupdf://tool/$id"))
                            .setPackage(context.packageName)
                    )
                    .build()
            }
            ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts)
        }
    }
}
