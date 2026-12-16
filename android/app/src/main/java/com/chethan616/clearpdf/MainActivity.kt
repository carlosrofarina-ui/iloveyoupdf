package com.chethan616.clearpdf

import android.content.Intent
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.core.view.WindowCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import com.chethan616.clearpdf.ui.DocsApp

open class MainActivity : ComponentActivity() {

    /** True for [DocumentActivity]: a document opened from another app, in its own window. */
    protected open val isDocumentWindow: Boolean = false

    override fun attachBaseContext(newBase: android.content.Context) {
        val savedLang = com.chethan616.clearpdf.data.repository.OnboardingManager.getSelectedLocale(newBase)
        val context = com.chethan616.clearpdf.ui.utils.LocaleHelper.getLocalizedContext(newBase, savedLang)
        super.attachBaseContext(context)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val savedLang = com.chethan616.clearpdf.data.repository.OnboardingManager.getSelectedLocale(this)
        com.chethan616.clearpdf.ui.utils.LocaleHelper.applyLocale(this, savedLang, recreate = false)

        installSplashScreen().setOnExitAnimationListener { splash ->
            // Never `splash.iconView` directly: it is null (and throws) when the window was not
            // started from the launcher — the WhatsApp "Abrir com" crash (see SplashExit).
            com.iloveyoupdf.app.ui.motion.SplashExit.run(
                icon = { splash.iconView },
                view = runCatching { splash.view }.getOrNull(),
                reduceMotion = com.iloveyoupdf.app.ui.motion.reduceMotion(this),
                remove = { splash.remove() },
            )
        }
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        // A file opened from another app (a file manager, a chat) gets its own window, like a
        // document in any desktop-class app (#29), instead of running inside the caller's task.
        // The launcher entry and shortcuts stay here.
        if (!isDocumentWindow && savedInstanceState == null && isExternalDocument(intent)) {
            runCatching {
                startActivity(
                    Intent(intent)
                        .setClass(this, DocumentActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_DOCUMENT or Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                )
                finish()
                @Suppress("DEPRECATION") overridePendingTransition(0, 0)
                return
            }
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        // Belt-and-suspenders against the translucent scrim Android can draw behind the nav bar
        // (API 29-34; reported as a "grey band" around it on some OEM skins/Android versions even
        // with enableEdgeToEdge()). The app paints its own full-bleed background in every screen,
        // so that scrim is never needed and only ever shows as a seam.
        if (Build.VERSION.SDK_INT in Build.VERSION_CODES.Q..Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            window.isNavigationBarContrastEnforced = false
        }

        // A locale change restarts this Activity. DocsApp animates both halves of that restart, so
        // the system's own cross-fade would just stack on top of ours.
        com.chethan616.clearpdf.ui.utils.LocaleHelper.suppressActivityTransition(this)

        // App shortcuts (iloveyoupdf://…) and App Links (https://iloveyoupdf.org/<locale>/<tool>)
        // → nav route; a link's language is applied when the app has it (AppLinkRouter).
        val appLink = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data?.let { uri ->
            com.iloveyoupdf.app.links.AppLinkRouter.parse(uri.scheme, uri.host, uri.path)
        }
        // applyLocale only touches AppCompat when the language really changes (no restart loop).
        if (savedInstanceState == null) appLink?.locale?.let { tag ->
            com.chethan616.clearpdf.ui.utils.LocaleHelper.applyLocale(this, tag)
        }
        val shortcutRoute: String? = appLink?.route

        // Share sheet (SEND / SEND_MULTIPLE of PDFs or images): remember the files and ask which
        // tool to use. "Abrir com" (VIEW) keeps opening the document directly, below.
        // The files are copied into the cache first (the URI grant is temporary); refused ones
        // (wrong type, too large, no permission) are explained in a toast.
        val sharedUris = if (intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE) {
            com.iloveyoupdf.app.share.ShareRouting.safeUrisOf(this@MainActivity, intent)
        } else emptyList()
        if (sharedUris.isNotEmpty()) {
            val fallbackMime = intent?.type
            lifecycleScope.launch {
                val result = withContext(kotlinx.coroutines.Dispatchers.IO) {
                    com.iloveyoupdf.app.share.IncomingFiles.import(applicationContext, sharedUris, fallbackMime)
                }
                result.problems.firstOrNull()?.let { (name, problem) ->
                    val msg = when (problem) {
                        com.iloveyoupdf.app.share.IncomingProblem.UNSUPPORTED_TYPE -> R.string.incoming_unsupported
                        com.iloveyoupdf.app.share.IncomingProblem.TOO_LARGE -> R.string.incoming_too_large
                        com.iloveyoupdf.app.share.IncomingProblem.NO_PERMISSION -> R.string.incoming_no_permission
                        com.iloveyoupdf.app.share.IncomingProblem.UNREADABLE -> R.string.incoming_unreadable
                    }
                    android.widget.Toast.makeText(this@MainActivity, getString(msg, name), android.widget.Toast.LENGTH_LONG).show()
                }
                com.iloveyoupdf.app.share.SharedInbox.files = result.files
                val route = if (result.files.isNotEmpty()) com.iloveyoupdf.app.share.SHARE_ROUTE else null
                setContent {
                    DocsApp(shortcutRoute = route, incomingPdfUri = null, documentWindow = isDocumentWindow)
                    com.iloveyoupdf.app.crash.CrashReportDialog()
                }
            }
            return
        }

        // Handle supported documents opened from other apps (VIEW/SEND).
        // The viewer converts office/text/image sources into a local PDF preview.
        val incomingPdfUri: Uri? = when (intent?.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
            }
            else -> null
        }?.takeIf { uri -> isSupportedDocumentIntent(intent?.type, uri.toString()) }
            ?.takeIf { uri -> com.iloveyoupdf.app.share.IncomingUriGuard.isAllowed(this, uri) }
            ?.takeUnless {
                // The last launch died less than a minute ago: don't feed it the same document
                // again (that is how one bad file became "o app apresenta falhas contínuas").
                // Home opens instead, with the crash report offered.
                val loop = com.iloveyoupdf.app.crash.CrashReporter.crashedRecently(this)
                if (loop) android.widget.Toast.makeText(this, R.string.ilyp_open_external_failed, android.widget.Toast.LENGTH_LONG).show()
                loop
            }

        // Route an incoming document by its kind: spreadsheets → interactive grid, images → image
        // editor, .docx → the Word editor, everything else → the PDF viewer.
        val effectiveRoute = if (incomingPdfUri != null) {
            val incomingName = queryDisplayName(incomingPdfUri)
            when (com.chethan616.clearpdf.utils.docKindOf(incomingName)) {
                com.chethan616.clearpdf.utils.DocKind.Excel -> "spreadsheet"
                com.chethan616.clearpdf.utils.DocKind.Image -> "image_editor"
                com.chethan616.clearpdf.utils.DocKind.Word ->
                    if (incomingName?.lowercase()?.trim()?.endsWith(".docx") == true) "docx_editor" else "pdf_viewer"
                else -> "pdf_viewer"
            }
        } else shortcutRoute

        if (isDocumentWindow && incomingPdfUri != null) {
            // Recents shows the document's name for its window.
            val label = queryDisplayName(incomingPdfUri)
            if (label != null) runCatching {
                @Suppress("DEPRECATION")
                setTaskDescription(android.app.ActivityManager.TaskDescription(label))
            }
        }

        setContent {
            DocsApp(shortcutRoute = effectiveRoute, incomingPdfUri = incomingPdfUri, documentWindow = isDocumentWindow)
            com.iloveyoupdf.app.crash.CrashReportDialog()
        }
    }

    /** A VIEW / SEND of a file (not our own `iloveyoupdf://` shortcuts). */
    private fun isExternalDocument(intent: Intent?): Boolean {
        intent ?: return false
        return when (intent.action) {
            Intent.ACTION_VIEW -> intent.data?.scheme.let { it == "content" || it == "file" } &&
                intent.data?.let { com.iloveyoupdf.app.share.IncomingUriGuard.isAllowed(this, it) } == true &&
                isSupportedDocumentIntent(intent.type, intent.data.toString())
            // shared files stay in this window and get the "choose a tool" screen
            else -> false
        }
    }

    private fun queryDisplayName(uri: Uri): String? = runCatching {
        contentResolver.query(uri, null, null, null, null)?.use { c ->
            val i = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
            if (i != -1 && c.moveToFirst()) c.getString(i) else null
        }
    }.getOrNull() ?: uri.lastPathSegment

    private fun isSupportedDocumentIntent(mimeType: String?, uriString: String): Boolean {
        val lower = uriString.lowercase()
        val supportedExtension = listOf(
            ".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".csv", ".txt", ".rtf",
            ".odt", ".ods", ".odp", ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".heic"
        ).any(lower::contains)
        return mimeType == null ||
            mimeType == "application/pdf" ||
            mimeType?.startsWith("image/") == true ||
            mimeType?.startsWith("text/") == true ||
            mimeType?.contains("word", ignoreCase = true) == true ||
            mimeType?.contains("excel", ignoreCase = true) == true ||
            mimeType?.contains("spreadsheet", ignoreCase = true) == true ||
            mimeType?.contains("presentation", ignoreCase = true) == true ||
            supportedExtension
    }

}
