package com.iloveyoupdf.app.offline

import com.iloveyoupdf.app.api.ApiError
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.io.path.createTempDirectory

class OfflineQueueTest {
    private fun queue() = OfflineQueue(createTempDirectory("queue").toFile())
    private fun input(name: String, body: String) = Triple(name, "application/pdf", { body.byteInputStream() as java.io.InputStream })

    @Test fun addCopiesInputsAndPersistsAcrossInstances() {
        val dir = createTempDirectory("q").toFile()
        val job = OfflineQueue(dir).add("ocr-pdf", listOf(input("a/b.pdf", "%PDF-a")), mapOf("languages" to "por"), now = 7, id = "j1")
        assertEquals("j1", job.id)
        assertEquals("%PDF-a", File(job.files[0].path).readText())
        assertFalse("no path separators in the copy", File(job.files[0].path).name.contains("/"))
        val again = OfflineQueue(dir).all()
        assertEquals(1, again.size)
        assertEquals(mapOf("languages" to "por"), again[0].values)
        assertEquals(JobStatus.PENDING, again[0].status)
        assertEquals(7L, again[0].createdAt)
    }

    @Test fun updateAndPendingFilter() {
        val q = queue()
        q.add("ocr-pdf", listOf(input("a.pdf", "1")), emptyMap(), id = "a")
        q.add("pdf-to-word", listOf(input("b.pdf", "2")), emptyMap(), id = "b")
        q.update("a") { it.copy(status = JobStatus.DONE, resultName = "a_ocr.pdf") }
        assertEquals(listOf("b"), q.pending().map { it.id })
        assertEquals("a_ocr.pdf", q.all().first { it.id == "a" }.resultName)
    }

    @Test fun removeDeletesInputs() {
        val dir = createTempDirectory("q").toFile()
        val q = OfflineQueue(dir)
        val job = q.add("ocr-pdf", listOf(input("a.pdf", "1")), emptyMap(), id = "x")
        q.remove("x")
        assertTrue(q.all().isEmpty())
        assertFalse(File(job.files[0].path).exists())
    }

    @Test fun corruptIndexReadsAsEmpty() {
        val dir = createTempDirectory("q").toFile()
        File(dir, "jobs.json").writeText("{not json")
        assertTrue(OfflineQueue(dir).all().isEmpty())
    }

    @Test fun onlyNetworkLikeErrorsAreRetried() {
        assertTrue(OfflineQueue.isTransient(ApiError.NETWORK))
        assertTrue(OfflineQueue.isTransient(ApiError.UNAVAILABLE))
        assertFalse(OfflineQueue.isTransient(ApiError.BAD_TYPE))
        assertFalse(OfflineQueue.isTransient(ApiError.MISSING_FIELD))
    }
}
