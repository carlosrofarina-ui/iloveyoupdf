package com.iloveyoupdf.app.share

import android.content.Intent
import android.net.Uri
import android.os.Build
import com.iloveyoupdf.app.tools.Runner
import com.iloveyoupdf.app.tools.Tool
import com.iloveyoupdf.app.tools.ToolCatalog

/** Navigation route of the "what to do with these files" screen. */
const val SHARE_ROUTE = "share_target"

/** A file received from another app (Share / "Abrir com"). */
data class SharedFile(val name: String, val mime: String?, val uri: String) {
    /** Extension from the name, else from the MIME type. */
    val extension: String
        get() = name.substringAfterLast('.', "").lowercase().ifEmpty { extensionFor(mime) }

    /** The name with an extension, so [Tool.accepts] can check it. */
    val nameWithExtension: String
        get() = if (name.substringAfterLast('.', "").isEmpty() && extension.isNotEmpty()) "$name.$extension" else name

    companion object {
        fun extensionFor(mime: String?): String = when (mime?.lowercase()) {
            "application/pdf" -> "pdf"
            "image/jpeg", "image/jpg" -> "jpg"
            "image/png" -> "png"
            "image/webp" -> "webp"
            "image/gif" -> "gif"
            "image/bmp" -> "bmp"
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document" -> "docx"
            "application/msword" -> "doc"
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" -> "xlsx"
            "application/vnd.ms-excel" -> "xls"
            "application/vnd.openxmlformats-officedocument.presentationml.presentation" -> "pptx"
            "application/vnd.ms-powerpoint" -> "ppt"
            "text/html" -> "html"
            "text/csv" -> "csv"
            else -> ""
        }
    }
}

/** What the user can do with the shared files. */
sealed interface ShareChoice {
    /** Open the single file in the reader / editor. */
    data object Open : ShareChoice
    data class UseTool(val tool: Tool) : ShareChoice
}

object ShareRouting {
    /** Local screens that can start from given files (the others pick their own). */
    val LOCAL_ROUTES_WITH_INPUT = setOf(ToolCatalog.Routes.SCAN, ToolCatalog.Routes.MERGE)

    /** Can [tool] start from [files]? Every file has an accepted extension and the count fits. */
    fun fits(tool: Tool, files: List<SharedFile>): Boolean {
        if (files.size !in tool.min..tool.max) return false
        if (!files.all { tool.accepts(it.nameWithExtension) }) return false
        return when (val r = tool.runner) {
            is Runner.Local -> r.route in LOCAL_ROUTES_WITH_INPUT
            Runner.Server, Runner.Sign, Runner.Compare -> r != Runner.Sign
        }
    }

    /** Open first (single file), then the on-device tools, then the server ones. */
    fun choices(files: List<SharedFile>): List<ShareChoice> {
        if (files.isEmpty()) return emptyList()
        val tools = ToolCatalog.tools.filter { fits(it, files) }.sortedBy { if (it.isLocal) 0 else 1 }
        return (if (files.size == 1) listOf(ShareChoice.Open) else emptyList()) + tools.map { ShareChoice.UseTool(it) }
    }

    /** The URIs of a SEND / SEND_MULTIPLE intent (or the data of a VIEW). */
    fun urisOf(intent: Intent?): List<Uri> {
        intent ?: return emptyList()
        return rawUrisOf(intent)
    }

    /** [urisOf] minus URIs that point into this app's private storage ([IncomingUriGuard]). */
    fun safeUrisOf(context: android.content.Context, intent: Intent?): List<Uri> =
        urisOf(intent).filter { IncomingUriGuard.isAllowed(context, it) }

    private fun rawUrisOf(intent: Intent): List<Uri> {
        return when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(stream(intent))
            Intent.ACTION_SEND_MULTIPLE -> streams(intent)
            Intent.ACTION_VIEW -> listOfNotNull(intent.data)
            else -> emptyList()
        }
    }

    private fun stream(intent: Intent): Uri? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }

    private fun streams(intent: Intent): List<Uri> =
        (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else {
            @Suppress("DEPRECATION")
            intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
        }).orEmpty()
}

/**
 * Files waiting for a screen: the Share screen fills it, the chosen tool's screen takes them once.
 * In memory only; the URI grants live as long as the activity that received them.
 */
object SharedInbox {
    @Volatile var files: List<SharedFile> = emptyList()
    @Volatile private var pending: Pair<String, List<SharedFile>>? = null

    /** Hands [files] to the tool [toolId]. */
    fun handTo(toolId: String, files: List<SharedFile>) { pending = toolId to files }

    /** The files handed to [toolId], once. */
    fun take(toolId: String): List<SharedFile> {
        val p = pending ?: return emptyList()
        if (p.first != toolId) return emptyList()
        pending = null
        return p.second
    }
}
