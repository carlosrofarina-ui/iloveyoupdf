package com.iloveyoupdf.app.ui.photo

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.os.ConfigurationCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.chethan616.clearpdf.scan.rememberDocumentScanner
import com.iloveyoupdf.app.photo.TranslateApi
import com.iloveyoupdf.app.tools.OcrLanguages
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.LocalIlypDark
import com.iloveyoupdf.app.ui.ResultFiles
import com.iloveyoupdf.app.ui.errorText
import com.iloveyoupdf.app.ui.motion.DoneCheck
import com.iloveyoupdf.app.ui.motion.SheetProcessing
import com.iloveyoupdf.app.ui.sign.BrandButton
import java.util.Locale

/** "Foto → Word / Traduzir": photos to an editable .docx, or their text translated. */
@Composable
fun PhotoTextScreen(onBack: () -> Unit, vm: PhotoTextViewModel = viewModel()) {
    val context = LocalContext.current
    val state by vm.state.collectAsState()
    val scan = rememberDocumentScanner(onPages = vm::add, onFinished = {}, onError = {})
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { vm.add(it) }
    PhotoTextContent(
        state,
        PhotoActions(
            onBack = onBack, onCamera = scan, onGallery = { gallery.launch("image/*") }, onRemove = vm::remove,
            onMode = vm::mode, onOcrLanguage = vm::ocrLanguage, onTarget = vm::target, onRun = vm::run, onCancel = vm::cancel,
            onSave = { state.wordFile?.let { ResultFiles.saveToDownloads(context, it, DOCX) } },
            onShare = { state.wordFile?.let { ResultFiles.share(context, it, DOCX) } },
            onOpen = { state.wordFile?.let { ResultFiles.open(context, it, DOCX) } },
        ),
    )
}

private const val DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

class PhotoActions(
    val onBack: () -> Unit = {}, val onCamera: () -> Unit = {}, val onGallery: () -> Unit = {}, val onRemove: (Int) -> Unit = {},
    val onMode: (PhotoMode) -> Unit = {}, val onOcrLanguage: (String) -> Unit = {}, val onTarget: (String) -> Unit = {},
    val onRun: () -> Unit = {}, val onCancel: () -> Unit = {},
    val onSave: () -> Unit = {}, val onShare: () -> Unit = {}, val onOpen: () -> Unit = {},
)

@Composable
private fun palette() = if (LocalIlypDark.current)
    Triple(Color(0xFFF5F6FA), Color(0xFFB7BED0), Brand.NightCard) else Triple(Brand.Navy, Color(0xFF5B6475), Color.White)

@Composable
fun PhotoTextContent(state: PhotoTextState, a: PhotoActions) {
    val (ink, sub, card) = palette()
    val locale = ConfigurationCompat.getLocales(LocalConfiguration.current)[0] ?: Locale.getDefault()
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = a.onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, null, tint = ink) }
            Text(stringResource(R.string.ilyp_photo_title), color = ink, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            IconButton(onClick = a.onGallery) { Icon(Icons.Rounded.PhotoLibrary, stringResource(R.string.ilyp_scan_gallery), tint = ink) }
            IconButton(onClick = a.onCamera) { Icon(Icons.Rounded.CameraAlt, stringResource(R.string.ilyp_scan_camera), tint = Brand.Red) }
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp, 4.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            // photos
            if (state.images.isEmpty()) {
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(card).padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    SheetProcessing(null, staticProgress = 0f)
                    Spacer(Modifier.height(10.dp))
                    Text(stringResource(R.string.ilyp_photo_empty), color = sub, fontSize = 14.sp)
                }
            } else {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    state.images.forEachIndexed { i, img ->
                        Box {
                            Image(img.thumb, null, Modifier.size(76.dp, 100.dp).clip(RoundedCornerShape(8.dp)).border(1.dp, sub.copy(alpha = 0.3f), RoundedCornerShape(8.dp)), contentScale = ContentScale.Crop)
                            Box(
                                Modifier.align(Alignment.TopEnd).padding(4.dp).size(22.dp).clip(CircleShape).background(Brand.Navy.copy(alpha = 0.8f))
                                    .then(Modifier.padding(3.dp)),
                            ) { Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_scan_delete), tint = Color.White, modifier = Modifier.fillMaxSize().clickable { a.onRemove(i) }) }
                        }
                    }
                }
            }
            // what to do
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(card).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Chips(listOf(PhotoMode.WORD to stringResource(R.string.ilyp_photo_mode_word), PhotoMode.TRANSLATE to stringResource(R.string.ilyp_photo_mode_translate)), state.mode, ink, a.onMode)
                Text(stringResource(R.string.ilyp_photo_ocr_language), color = ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                if (state.mode == PhotoMode.WORD) {
                    Chips(OcrLanguages.CODES.map { it to OcrLanguages.label(it, locale) }, state.ocrLanguage, ink, a.onOcrLanguage)
                    Text(stringResource(R.string.ilyp_photo_word_hint), color = sub, fontSize = 12.sp, lineHeight = 16.sp)
                } else {
                    Text(stringResource(R.string.ilyp_photo_ocr_on_device), color = sub, fontSize = 12.sp, lineHeight = 16.sp)
                    Text(stringResource(R.string.ilyp_photo_target), color = ink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    Chips(TranslateApi.TARGETS.map { it to Locale.forLanguageTag(it).getDisplayName(locale).replaceFirstChar { c -> c.titlecase(locale) } }, state.target, ink, a.onTarget)
                }
            }
            // results
            state.recognized?.let { TextCard(stringResource(R.string.ilyp_photo_recognized), it, ink, sub, card) }
            state.translated?.let { TextCard(stringResource(R.string.ilyp_photo_translated), it, ink, sub, card) }
            if (state.comingSoon) {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Brand.Blush).padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Rounded.Schedule, null, tint = Brand.Red)
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text(stringResource(R.string.ilyp_photo_soon_title), color = Brand.Navy, fontWeight = FontWeight.Bold)
                        Text(stringResource(R.string.ilyp_photo_soon_body), color = Brand.Navy.copy(alpha = 0.8f), fontSize = 13.sp)
                    }
                }
            }
            state.error?.let { Text(errorText(it), color = Brand.Red, fontSize = 14.sp) }
        }
        Column(Modifier.fillMaxWidth().background(card).navigationBarsPadding().padding(16.dp, 12.dp)) {
            when {
                state.step != null -> Row(verticalAlignment = Alignment.CenterVertically) {
                    SheetProcessing(stepLabel(state.step), Modifier.weight(1f), size = 56.dp)
                    TextButton(onClick = a.onCancel) { Text(stringResource(R.string.ilyp_sign_cancel)) }
                }
                state.wordFile != null -> {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        DoneCheck(size = 40.dp); Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.ilyp_photo_word_done), color = ink, fontWeight = FontWeight.Bold)
                            Text(state.wordFile.name, color = sub, fontSize = 12.sp, maxLines = 1)
                        }
                        TextButton(onClick = a.onOpen) { Text(stringResource(R.string.ilyp_ui_open)) }
                    }
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(onClick = a.onSave, modifier = Modifier.weight(1f).height(52.dp), shape = RoundedCornerShape(16.dp), border = BorderStroke(1.5.dp, Brand.Red)) {
                            Text(stringResource(R.string.ilyp_scan_save), color = Brand.Red, maxLines = 1)
                        }
                        com.iloveyoupdf.app.ui.components.ShareCtaButton(onClick = a.onShare, modifier = Modifier.weight(1f), label = stringResource(R.string.ilyp_scan_share), fill = true)
                    }
                }
                else -> BrandButton(
                    stringResource(if (state.mode == PhotoMode.WORD) R.string.ilyp_photo_run_word else R.string.ilyp_photo_run_translate),
                    null, a.onRun, Modifier.fillMaxWidth(), enabled = state.images.isNotEmpty(),
                )
            }
        }
    }
}

@Composable
private fun stepLabel(step: PhotoStep) = stringResource(
    when (step) {
        PhotoStep.READING -> R.string.ilyp_photo_step_reading
        PhotoStep.OCR -> R.string.ilyp_photo_step_ocr
        PhotoStep.CONVERTING -> R.string.ilyp_photo_step_converting
        PhotoStep.TRANSLATING -> R.string.ilyp_photo_step_translating
    }
)

@Composable
private fun <T> Chips(options: List<Pair<T, String>>, selected: T, ink: Color, onSelect: (T) -> Unit) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEach { (v, label) ->
            FilterChip(
                selected = v == selected, onClick = { onSelect(v) }, label = { Text(label) },
                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Brand.Red, selectedLabelColor = Color.White, labelColor = ink),
            )
        }
    }
}

@Composable
private fun TextCard(title: String, text: String, ink: Color, sub: Color, card: Color) {
    val clipboard = LocalClipboardManager.current
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(card).padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, color = ink, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            IconButton(onClick = { clipboard.setText(AnnotatedString(text)) }) {
                Icon(Icons.Rounded.ContentCopy, stringResource(R.string.ilyp_photo_copy), tint = sub)
            }
        }
        SelectionContainer { Text(text, color = ink, fontSize = 15.sp, lineHeight = 21.sp) }
    }
}
