package com.iloveyoupdf.app.widget

import com.iloveyoupdf.app.history.HistoryItem

/** One row of the home-screen widget. */
data class WidgetFile(val name: String, val uri: String, val mime: String?, val createdAt: Long)

object WidgetFiles {
    const val MAX = 3

    /** Pure: the newest files the app generated (not the ones opened from elsewhere), max [max]. */
    fun pick(items: List<HistoryItem>, max: Int = MAX): List<WidgetFile> =
        items.asSequence()
            .filter { it.source == HistoryItem.SOURCE_GENERATED }
            .sortedByDescending { it.createdAt }
            .distinctBy { it.uri }
            .take(max)
            .map { WidgetFile(it.name, it.uri, it.mime, it.createdAt) }
            .toList()
}
