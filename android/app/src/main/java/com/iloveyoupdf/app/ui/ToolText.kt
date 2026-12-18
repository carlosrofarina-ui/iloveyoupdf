package com.iloveyoupdf.app.ui

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import com.iloveyoupdf.app.api.ApiError
import com.iloveyoupdf.app.tools.Tool
import com.iloveyoupdf.app.tools.ToolCatalog
import com.iloveyoupdf.app.tools.ToolGroup
import com.iloveyoupdf.app.tools.ToolStrings

/** Resolves the site's messages (generated ToolStrings) by key; falls back to the key. */
@Composable
fun msg(key: String, vararg args: Any): String {
    val id = ToolStrings.byKey[key] ?: return key
    return stringResource(id, *args)
}

fun msgRes(key: String): Int? = ToolStrings.byKey[key]

fun toolKey(tool: Tool) = tool.id.replace('-', '_')

@Composable fun toolName(tool: Tool) = msg("tool_${toolKey(tool)}_name")
@Composable fun toolDesc(tool: Tool) = msg("tool_${toolKey(tool)}_desc")
@Composable fun groupName(group: ToolGroup) = msg("group_${group.id}")
@Composable fun fieldLabel(name: String) = msg("field_${name}_label")
@Composable fun choiceLabel(field: String, choice: String) =
    if (field == "languages") com.iloveyoupdf.app.tools.OcrLanguages.label(
        choice, androidx.core.os.ConfigurationCompat.getLocales(androidx.compose.ui.platform.LocalConfiguration.current)[0] ?: java.util.Locale.getDefault(),
    )
    else msg("field_${field}_${ToolCatalog.choiceKey(choice).replace('-', '_')}")
fun fieldHintKey(name: String) = "field_${name}_hint"

@Composable
fun errorText(error: ApiError): String = when (error) {
    ApiError.CANCELLED -> stringResource(com.chethan616.clearpdf.R.string.ilyp_ui_error_cancelled)
    ApiError.TOO_LARGE -> msg("error_too_large", 100)
    else -> msg("error_${error.code}")
}

fun toolIcon(id: String): ImageVector = when (id) {
    "merge-pdf" -> Icons.Rounded.MergeType
    "split-pdf" -> Icons.Rounded.CallSplit
    "organize-pdf" -> Icons.Rounded.ViewModule
    "rotate-pdf" -> Icons.Rounded.RotateRight
    "compare-pdf" -> Icons.Rounded.CompareArrows
    "compress-pdf" -> Icons.Rounded.Compress
    "repair-pdf" -> Icons.Rounded.Build
    "ocr-pdf" -> Icons.Rounded.DocumentScanner
    "pdf-to-pdfa" -> Icons.Rounded.Inventory2
    "compress-image" -> Icons.Rounded.PhotoSizeSelectSmall
    "word-to-pdf" -> Icons.Rounded.Description
    "powerpoint-to-pdf" -> Icons.Rounded.Slideshow
    "excel-to-pdf" -> Icons.Rounded.TableChart
    "jpg-to-pdf" -> Icons.Rounded.Image
    "html-to-pdf" -> Icons.Rounded.Code
    "pdf-to-word" -> Icons.Rounded.Article
    "pdf-to-powerpoint" -> Icons.Rounded.CoPresent
    "pdf-to-excel" -> Icons.Rounded.GridOn
    "pdf-to-jpg" -> Icons.Rounded.Collections
    "extract-text" -> Icons.Rounded.TextSnippet
    "page-numbers" -> Icons.Rounded.FormatListNumbered
    "watermark" -> Icons.Rounded.BrandingWatermark
    "crop-pdf" -> Icons.Rounded.Crop
    "sign-pdf" -> Icons.Rounded.Draw
    "resize-image" -> Icons.Rounded.AspectRatio
    "convert-to-jpg" -> Icons.Rounded.Transform
    "protect-pdf" -> Icons.Rounded.Lock
    "unlock-pdf" -> Icons.Rounded.LockOpen
    "redact-pdf" -> Icons.Rounded.FormatStrikethrough
    "invoice-reader" -> Icons.Rounded.ReceiptLong
    "xml-to-danfe" -> Icons.Rounded.DataObject
    "sanitize-pdf" -> Icons.Rounded.CleaningServices
    "heic-to-pdf", "heic-to-jpg" -> Icons.Rounded.PhotoCamera
    "webp-to-pdf", "webp-to-png", "pdf-to-png" -> Icons.Rounded.Image
    "tiff-to-pdf" -> Icons.Rounded.Layers
    "dxf-to-pdf", "pdf-to-dxf", "pdf-to-svg" -> Icons.Rounded.Gesture
    "remove-blank-pages" -> Icons.Rounded.LayersClear
    "remove-duplicate-pages" -> Icons.Rounded.FilterNone
    "split-pdf-by-size" -> Icons.Rounded.Scale
    "split-pdf-by-bookmarks" -> Icons.Rounded.Bookmarks
    else -> Icons.Rounded.PictureAsPdf
}

/** A tool's name outside Compose (launcher shortcuts); falls back to the id. */
fun toolNameFor(context: android.content.Context, toolId: String): String {
    val tool = ToolCatalog.byId(toolId) ?: return toolId
    val id = msgRes("tool_${toolKey(tool)}_name") ?: return toolId
    return context.getString(id)
}
