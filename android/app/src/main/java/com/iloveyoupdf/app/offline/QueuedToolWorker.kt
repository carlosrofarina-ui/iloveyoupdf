package com.iloveyoupdf.app.offline

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.api.ApiResult
import com.iloveyoupdf.app.api.ApiSettings
import com.iloveyoupdf.app.api.UploadFile
import com.iloveyoupdf.app.tools.ToolCatalog
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.TimeUnit

/** Is there a usable connection right now? */
object Connectivity {
    fun isOnline(context: Context): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }
}

/** Online state that follows the system's network callbacks. */
@Composable
fun rememberOnline(): Boolean {
    val context = LocalContext.current
    var online by remember { mutableStateOf(runCatching { Connectivity.isOnline(context) }.getOrDefault(true)) }
    DisposableEffect(context) {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { online = true }
            override fun onLost(network: Network) { online = Connectivity.isOnline(context) }
        }
        val registered = runCatching {
            cm?.registerNetworkCallback(NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), callback)
        }.isSuccess
        onDispose { if (registered) runCatching { cm?.unregisterNetworkCallback(callback) } }
    }
    return online
}

/**
 * Runs the queued server tools once WorkManager sees a network. Each result is kept in
 * `filesDir/queue-results`, added to the recents (and so to the history) and announced with a
 * notification when allowed. Transient errors retry with backoff; others mark the job failed.
 */
class QueuedToolWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val queue = OfflineQueue.of(applicationContext)
        val client = ApiSettings.client(applicationContext)
        val outDir = File(applicationContext.filesDir, "queue-results").apply { mkdirs() }
        var retry = false
        for (job in queue.pending()) {
            val tool = ToolCatalog.byId(job.toolId)
            if (tool == null) { queue.update(job.id) { it.copy(status = JobStatus.FAILED, error = "unknown_tool") }; continue }
            val uploads = job.files.map { f -> UploadFile(f.name, f.mime, File(f.path).length()) { File(f.path).inputStream() } }
            when (val r = runCatching { client.run(tool, uploads, job.values, outDir) }.getOrElse { ApiResult.Failure(com.iloveyoupdf.app.api.ApiError.NETWORK) }) {
                is ApiResult.Success -> {
                    queue.update(job.id) {
                        it.copy(status = JobStatus.DONE, resultPath = r.file.absolutePath, resultName = r.fileName, resultMime = r.mime, attempts = it.attempts + 1)
                    }
                    File(applicationContext.filesDir, "queue/${job.id}").listFiles()?.forEach { it.delete() }
                    com.chethan616.clearpdf.data.repository.RecentFilesManager.addRecent(
                        applicationContext,
                        com.chethan616.clearpdf.data.repository.RecentFile(
                            name = r.fileName, uriString = Uri.fromFile(r.file).toString(),
                            timestamp = System.currentTimeMillis(), sizeBytes = r.file.length(),
                        ),
                    )
                    notifyDone(r.fileName)
                }
                is ApiResult.Failure -> {
                    val attempts = job.attempts + 1
                    if (OfflineQueue.isTransient(r.error) && attempts < OfflineQueue.MAX_ATTEMPTS) {
                        queue.update(job.id) { it.copy(attempts = attempts) }
                        retry = true
                    } else {
                        queue.update(job.id) { it.copy(status = JobStatus.FAILED, error = r.error.code, attempts = attempts) }
                    }
                }
            }
        }
        if (retry) Result.retry() else Result.success()
    }

    @android.annotation.SuppressLint("MissingPermission") // checked just below for API 33+
    private fun notifyDone(name: String) {
        val ctx = applicationContext
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.getSystemService(NotificationManager::class.java)?.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, ctx.getString(R.string.ilyp_queue_channel), NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val n = NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(ctx.getString(R.string.ilyp_queue_done_title))
            .setContentText(name)
            .setAutoCancel(true)
            .build()
        runCatching { NotificationManagerCompat.from(ctx).notify(name.hashCode(), n) }
    }

    companion object {
        private const val CHANNEL_ID = "ilyp_queue"
        private const val WORK_NAME = "ilyp_offline_queue"

        /** Schedules (or keeps) the drain for when a network is available. */
        fun schedule(context: Context) {
            val request = OneTimeWorkRequestBuilder<QueuedToolWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }

        /** Queues a server tool run on [uris] and schedules it. */
        fun enqueue(context: Context, toolId: String, uris: List<Uri>, values: Map<String, String>): QueuedJob {
            val job = OfflineQueue.of(context).add(toolId, OfflineQueue.inputsFrom(context, uris), values)
            schedule(context)
            return job
        }
    }
}
