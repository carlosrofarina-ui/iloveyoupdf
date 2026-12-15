package com.iloveyoupdf.app.history

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * Background text indexing for "Meus PDFs": extracts the text layer of files never indexed, a
 * batch at a time, and re-enqueues itself while there's more (incremental; the UI never waits on
 * it). With [KEY_OCR_ID] it instead OCRs one file the user asked for ("indexar com OCR").
 */
class HistoryIndexWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val app = applicationContext
        val ocrId = inputData.getLong(KEY_OCR_ID, -1)
        if (ocrId >= 0) {
            runCatching { HistoryRepository.indexWithOcr(app, ocrId) }
            return@withContext Result.success()
        }
        val store = HistoryStore.get(app)
        val batch = store.unindexed(BATCH)
        batch.forEach { item ->
            // a file that fails (gone, no permission) is marked so it isn't retried forever
            runCatching { HistoryRepository.index(app, item.id) }.onFailure { store.markNoText(item.id) }
        }
        if (batch.size == BATCH) enqueue(app)
        Result.success()
    }

    companion object {
        private const val NAME = "ilyp_history_index"
        private const val KEY_OCR_ID = "ocr_id"
        private const val BATCH = 10

        fun enqueue(context: Context) {
            val req = OneTimeWorkRequestBuilder<HistoryIndexWorker>()
                .setConstraints(Constraints.Builder().setRequiresStorageNotLow(true).build())
                .build()
            runCatching { WorkManager.getInstance(context).enqueueUniqueWork(NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, req) }
        }

        fun enqueueOcr(context: Context, id: Long) {
            val req = OneTimeWorkRequestBuilder<HistoryIndexWorker>()
                .setInputData(Data.Builder().putLong(KEY_OCR_ID, id).build())
                .setBackoffCriteria(BackoffPolicy.LINEAR, 30, TimeUnit.SECONDS)
                .build()
            runCatching { WorkManager.getInstance(context).enqueueUniqueWork("$NAME-ocr-$id", ExistingWorkPolicy.KEEP, req) }
        }

        /** Work name observed by the UI to show "indexando…" for a file. */
        fun ocrWorkName(id: Long) = "$NAME-ocr-$id"
    }
}
