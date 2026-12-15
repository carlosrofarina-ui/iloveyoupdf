package com.iloveyoupdf.app.shortcuts

import com.iloveyoupdf.app.history.HistoryItem
import com.iloveyoupdf.app.widget.WidgetFiles
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RecentToolsTest {
    @Test fun pushMovesToFrontDedupesAndCaps() {
        var l = emptyList<String>()
        l = RecentTools.push(l, "a"); l = RecentTools.push(l, "b"); l = RecentTools.push(l, "c")
        assertEquals(listOf("c", "b", "a"), l)
        assertEquals(listOf("a", "c", "b"), RecentTools.push(l, "a"))
        assertEquals(listOf("d", "c", "b"), RecentTools.push(l, "d"))
    }

    @Test fun routeMapsToToolId() {
        assertEquals("merge-pdf", RecentTools.toolIdForRoute("merge_pdf"))
        assertEquals("protect-pdf", RecentTools.toolIdForRoute("remote_tool/protect-pdf"))
        assertEquals("ocr-pdf", RecentTools.toolIdForRoute("remote_tool/{toolId}", "ocr-pdf"))
        assertNull(RecentTools.toolIdForRoute("home"))
        assertNull(RecentTools.toolIdForRoute("remote_tool/nope"))
        assertNull(RecentTools.toolIdForRoute(null))
    }

    @Test fun slotsRespectLauncherLimit() {
        assertEquals(3, RecentTools.slots(limit = 15, staticCount = 5))
        assertEquals(0, RecentTools.slots(limit = 5, staticCount = 5))
        assertEquals(1, RecentTools.slots(limit = 6, staticCount = 5))
    }

    private fun item(id: Long, created: Long, source: String = HistoryItem.SOURCE_GENERATED) =
        HistoryItem(id, "content://f/$id", "f$id.pdf", createdAt = created, source = source)

    @Test fun widgetShowsLatestThreeGenerated() {
        val picked = WidgetFiles.pick(listOf(item(1, 10), item(2, 40), item(3, 30, HistoryItem.SOURCE_OPENED), item(4, 20), item(5, 50)))
        assertEquals(listOf("f5.pdf", "f2.pdf", "f4.pdf"), picked.map { it.name })
    }

    @Test fun widgetEmptyState() {
        assertTrue(WidgetFiles.pick(emptyList()).isEmpty())
        assertTrue(WidgetFiles.pick(listOf(item(1, 1, HistoryItem.SOURCE_OPENED))).isEmpty())
    }
}
