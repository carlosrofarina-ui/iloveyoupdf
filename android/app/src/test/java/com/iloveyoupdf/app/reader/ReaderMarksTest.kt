package com.iloveyoupdf.app.reader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReaderMarksTest {
    private val bytes = "%PDF-1.7 conteúdo".toByteArray()

    @Test fun persistedUriKeyIgnoresContent() {
        val a = ReaderMarks.docKey("content://x/1", true, bytes, 10, "a.pdf")
        val b = ReaderMarks.docKey("content://x/1", true, "outro".toByteArray(), 99, "b.pdf")
        assertEquals(a, b)
        assertTrue(a.startsWith("u:"))
    }

    @Test fun transientUriKeyFollowsContentAndName() {
        val a = ReaderMarks.docKey("content://share/111", false, bytes, 10, "a.pdf")
        val b = ReaderMarks.docKey("content://share/222", false, bytes, 10, "a.pdf")
        assertEquals("same file shared twice gets the same key", a, b)
        assertTrue(a.startsWith("c:"))
        assertNotEquals(a, ReaderMarks.docKey("content://share/111", false, bytes, 10, "b.pdf"))
        assertNotEquals(a, ReaderMarks.docKey("content://share/111", false, bytes, 11, "a.pdf"))
    }

    @Test fun unreadableContentFallsBackToUri() {
        assertTrue(ReaderMarks.docKey("content://x", false, null, -1, null).startsWith("u:"))
    }

    @Test fun positionRoundTrips() {
        val p = ReadingPosition(41, 1.75f)
        assertEquals(p, ReaderMarks.decodePosition(ReaderMarks.encodePosition(p)))
    }

    @Test fun badPositionsAreRejected() {
        assertNull(ReaderMarks.decodePosition(null))
        assertNull(ReaderMarks.decodePosition("abc"))
        assertNull(ReaderMarks.decodePosition("-3|1.0"))
        assertEquals(ReadingPosition(2, 1f), ReaderMarks.decodePosition("2|NaN"))
        assertEquals(ReadingPosition(2, 1f), ReaderMarks.decodePosition("2"))
    }

    @Test fun bookmarksRoundTripSortedAndToggle() {
        val set = ReaderMarks.toggle(ReaderMarks.toggle(setOf(9, 2), 5), 9)
        assertEquals(listOf(2, 5), set.toList())
        assertEquals("2,5", ReaderMarks.encodeBookmarks(set))
        assertEquals(setOf(2, 5), ReaderMarks.decodeBookmarks("5, 2,x,-1"))
        assertEquals(emptySet<Int>(), ReaderMarks.decodeBookmarks(null))
    }

    @Test fun visibleDropsPagesBeyondTheDocument() {
        assertEquals(listOf(0, 3), ReaderMarks.visible(setOf(3, 0, 10), 4))
    }

    @Test fun resumeIsOfferedOnlyWhenUseful() {
        assertEquals(7, ReaderMarks.resumeOffer(ReadingPosition(7), 20, 0))
        assertNull("first page", ReaderMarks.resumeOffer(ReadingPosition(0), 20, 0))
        assertNull("already there", ReaderMarks.resumeOffer(ReadingPosition(7), 20, 7))
        assertNull("page gone", ReaderMarks.resumeOffer(ReadingPosition(30), 20, 0))
        assertNull("nothing saved", ReaderMarks.resumeOffer(null, 20, 0))
    }
}
