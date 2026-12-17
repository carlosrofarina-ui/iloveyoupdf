package com.iloveyoupdf.app.crash

import android.content.Context
import android.content.Intent
import android.os.Build
import com.chethan616.clearpdf.BuildConfig
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * On-device crash report, no external service: an uncaught exception's stack trace is written to
 * app storage; the next launch offers "Compartilhar relatório" (plain text via the share sheet) or
 * "Ignorar". The report holds only the stack trace, the app version and the device model/Android
 * version; URIs and paths in exception messages are masked ([sanitize]).
 */
object CrashReporter {
    private const val DIR = "crash"
    private const val FILE = "last-crash.txt"
    private const val STAMP = "last-crash.time"

    /** A crash this recent means the last launch died: don't auto-open the same document again. */
    const val RECENT_CRASH_MS = 60_000L

    @Volatile private var installed = false

    fun install(context: Context) {
        if (installed) return
        installed = true
        val app = context.applicationContext ?: context
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching { save(app, error, System.currentTimeMillis()) }
            if (previous != null) previous.uncaughtException(thread, error)
            else {
                android.os.Process.killProcess(android.os.Process.myPid())
                kotlin.system.exitProcess(10)
            }
        }
    }

    private fun dir(context: Context) = File(context.filesDir, DIR)

    fun save(context: Context, error: Throwable, now: Long) {
        val d = dir(context).apply { mkdirs() }
        File(d, FILE).writeText(format(error, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE, Build.MANUFACTURER, Build.MODEL, Build.VERSION.RELEASE, Build.VERSION.SDK_INT, now))
        File(d, STAMP).writeText(now.toString())
    }

    private const val HANDLED = "last-error.txt"

    /**
     * An error the app caught and showed (e.g. the scanner could not make the PDF): same report
     * format, kept apart from crashes, so it never blocks reopening a document. [where] is a fixed
     * tag ("scanner/export"); no document content, URIs or paths go in (sanitized).
     */
    fun saveHandled(context: Context, where: String, error: Throwable, now: Long = System.currentTimeMillis()): String {
        val report = "Where: $where\n" + format(error, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE, Build.MANUFACTURER, Build.MODEL, Build.VERSION.RELEASE, Build.VERSION.SDK_INT, now)
        runCatching { File(dir(context).apply { mkdirs() }, HANDLED).writeText(report) }
        return report
    }

    /** The last caught-error report ([saveHandled]), or null. */
    fun lastHandled(context: Context): String? =
        runCatching { File(dir(context), HANDLED).takeIf { it.isFile }?.readText() }.getOrNull()

    /** The saved report, or null. */
    fun pending(context: Context): String? =
        runCatching { File(dir(context), FILE).takeIf { it.isFile }?.readText() }.getOrNull()

    /** When the saved crash happened (epoch ms), or null. */
    fun crashedAt(context: Context): Long? =
        runCatching { File(dir(context), STAMP).readText().trim().toLong() }.getOrNull()

    fun crashedRecently(context: Context, now: Long = System.currentTimeMillis()): Boolean =
        crashedAt(context)?.let { now - it in 0..RECENT_CRASH_MS } == true

    fun clear(context: Context) {
        runCatching { dir(context).deleteRecursively() }
    }

    /** The share-sheet intent carrying the report as plain text. */
    fun shareIntent(report: String, subject: String): Intent = Intent(Intent.ACTION_SEND)
        .setType("text/plain")
        .putExtra(Intent.EXTRA_SUBJECT, subject)
        .putExtra(Intent.EXTRA_TEXT, report)

    /** Pure: the report text. */
    fun format(
        error: Throwable, versionName: String, versionCode: Int,
        manufacturer: String, model: String, release: String, sdk: Int, now: Long,
    ): String {
        val time = SimpleDateFormat("yyyy-MM-dd HH:mm:ss 'UTC'", Locale.US)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(now))
        return buildString {
            appendLine("iloveyoupdf $versionName ($versionCode)")
            appendLine("Device: $manufacturer $model · Android $release (API $sdk)")
            appendLine("Time: $time")
            appendLine()
            append(sanitize(error.stackTraceToString()))
        }.take(60_000)
    }

    private val uriPattern = Regex("""(content|file)://\S+""")
    private val pathPattern = Regex("""/(storage|sdcard|data/user|data/data)/\S+""")

    /** Pure: masks URIs and file paths (they can contain file or user names). */
    fun sanitize(text: String): String = text
        .replace(uriPattern) { "${it.groupValues[1]}://…" }
        .replace(pathPattern) { "/${it.groupValues[1]}/…" }
}
