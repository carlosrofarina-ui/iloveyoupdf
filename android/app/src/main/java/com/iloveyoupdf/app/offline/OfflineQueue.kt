package com.iloveyoupdf.app.offline

import android.content.Context
import android.net.Uri
import com.iloveyoupdf.app.api.ApiError
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

@Serializable
data class QueuedFile(val name: String, val mime: String, val path: String)

@Serializable
enum class JobStatus { PENDING, DONE, FAILED }

/** A server tool run waiting for the connection: inputs are copied into the app, so they survive. */
@Serializable
data class QueuedJob(
    val id: String,
    val toolId: String,
    val files: List<QueuedFile>,
    val values: Map<String, String> = emptyMap(),
    val createdAt: Long,
    val status: JobStatus = JobStatus.PENDING,
    val resultPath: String? = null,
    val resultName: String? = null,
    val resultMime: String? = null,
    val error: String? = null,
    val attempts: Int = 0,
)

/**
 * The offline queue, persisted as JSON in [dir] (`filesDir/queue`). Pure file I/O so it can be
 * tested on the JVM; [QueuedToolWorker] drains it when WorkManager sees a network.
 */
class OfflineQueue(private val dir: File) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val index get() = File(dir, "jobs.json")

    @Synchronized fun all(): List<QueuedJob> =
        runCatching { json.decodeFromString<List<QueuedJob>>(index.readText()) }.getOrDefault(emptyList())

    fun pending(): List<QueuedJob> = all().filter { it.status == JobStatus.PENDING }

    @Synchronized private fun save(jobs: List<QueuedJob>) {
        dir.mkdirs()
        val tmp = File(dir, "jobs.json.tmp")
        tmp.writeText(json.encodeToString(jobs))
        if (!tmp.renameTo(index)) { index.delete(); tmp.renameTo(index) }
    }

    /** Copies each input (name, mime, bytes) into the queue and adds a pending job. */
    @Synchronized fun add(
        toolId: String, inputs: List<Triple<String, String, () -> java.io.InputStream>>, values: Map<String, String>,
        now: Long = System.currentTimeMillis(), id: String = UUID.randomUUID().toString(),
    ): QueuedJob {
        val jobDir = File(dir, id).apply { mkdirs() }
        val files = inputs.mapIndexed { i, (name, mime, open) ->
            val f = File(jobDir, "$i-" + name.replace(Regex("[/\\\\]"), "_"))
            open().use { input -> f.outputStream().use { input.copyTo(it) } }
            QueuedFile(name, mime, f.absolutePath)
        }
        val job = QueuedJob(id, toolId, files, values, now)
        save(all() + job)
        return job
    }

    @Synchronized fun update(id: String, change: (QueuedJob) -> QueuedJob) {
        save(all().map { if (it.id == id) change(it) else it })
    }

    /** Removes a job and its copied inputs (results already saved elsewhere stay). */
    @Synchronized fun remove(id: String) {
        File(dir, id).deleteRecursively()
        save(all().filterNot { it.id == id })
    }

    companion object {
        fun of(context: Context) = OfflineQueue(File(context.filesDir, "queue"))

        /** Errors worth retrying later (no network, server down) vs. final ones (bad file, missing field). */
        fun isTransient(error: ApiError): Boolean = error == ApiError.NETWORK || error == ApiError.UNAVAILABLE || error == ApiError.UPSTREAM

        /** Gives up on transient errors after this many tries. */
        const val MAX_ATTEMPTS = 8

        fun inputsFrom(context: Context, uris: List<Uri>): List<Triple<String, String, () -> java.io.InputStream>> = uris.map { uri ->
            val up = com.iloveyoupdf.app.ui.ResultFiles.upload(context, uri)
            Triple(up.name, up.mime, up.open)
        }
    }
}
