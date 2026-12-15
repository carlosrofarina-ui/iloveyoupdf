package com.iloveyoupdf.app.ui.reader

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.FormatSize
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.reader.BlockKind
import com.iloveyoupdf.app.reader.ReadAloudPlayer
import com.iloveyoupdf.app.reader.ReadAloudState
import com.iloveyoupdf.app.reader.ReaderPrefs
import com.iloveyoupdf.app.reader.ReaderTheme
import com.iloveyoupdf.app.reader.ReflowBlock
import com.iloveyoupdf.app.reader.ReflowLine
import com.iloveyoupdf.app.reader.Reflow
import com.iloveyoupdf.app.reader.SpeechRates
import com.iloveyoupdf.app.reader.buildUtterances
import com.iloveyoupdf.app.reader.firstUtteranceOnPage
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.motion.rememberReduceMotion
import kotlinx.coroutines.launch
import java.util.Locale

/** Colours of the reading page for one [ReaderTheme] (all pairs meet WCAG AA). */
data class ReaderColors(val page: Color, val ink: Color, val muted: Color, val highlight: Color, val bar: Color)

fun readerColors(theme: ReaderTheme) = when (theme) {
    ReaderTheme.LIGHT -> ReaderColors(Color.White, Brand.Navy, Color(0xFF5B6475), Brand.Blush, Color(0xFFF6F7FA))
    ReaderTheme.SEPIA -> ReaderColors(Color(0xFFF6EEDC), Color(0xFF3E3022), Color(0xFF6B5A45), Color(0xFFF3D3B8), Color(0xFFEDE2CA))
    ReaderTheme.DARK -> ReaderColors(Color(0xFF111827), Color(0xFFE8EAF0), Color(0xFFA9B1C2), Color(0xFF5A1320), Color(0xFF1B2539))
}

/** Rows of the reading list: a page divider, then that page's blocks. */
sealed interface ReadItem {
    data class PageHeader(val page: Int) : ReadItem
    data class Block(val index: Int, val block: ReflowBlock) : ReadItem
}

fun readItems(blocks: List<ReflowBlock>): List<ReadItem> = buildList {
    var last = -1
    blocks.forEachIndexed { i, b ->
        if (b.page != last) { add(ReadItem.PageHeader(b.page)); last = b.page }
        add(ReadItem.Block(i, b))
    }
}

class ReadingActions(
    val onClose: () -> Unit = {},
    val onPrefs: (ReaderPrefs) -> Unit = {},
    val onToggleSettings: () -> Unit = {},
    val onPlayPause: () -> Unit = {},
    val onPrevious: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onRate: (Float) -> Unit = {},
    val onVoice: (String?) -> Unit = {},
    val onTapBlock: (Int) -> Unit = {},
    val onRunOcr: () -> Unit = {},
)

/**
 * Reading mode over the PDF viewer: the document's text reflowed into headings and paragraphs,
 * with its own look and the read-aloud player. Opens at [startPage]; [onClose] gives back the page
 * being read so the viewer follows. Speech stops when this closes.
 */
@Composable
fun ReadingModeOverlay(
    title: String,
    linesByPage: Map<Int, List<ReflowLine>>,
    loading: Boolean,
    startPage: Int,
    autoPlay: Boolean,
    pageImage: (Int) -> ImageBitmap?,
    onRunOcr: () -> Unit,
    onClose: (page: Int) -> Unit,
) {
    val context = LocalContext.current
    var prefs by remember { mutableStateOf(ReaderPrefs.load(context)) }
    var showSettings by rememberSaveable { mutableStateOf(false) }
    val blocks = remember(linesByPage) { linesByPage.keys.sorted().flatMap { Reflow.page(it, linesByPage[it].orEmpty()) } }
    val items = remember(blocks) { readItems(blocks) }
    val utterances = remember(blocks) { buildUtterances(blocks) }
    val player by ReadAloudPlayer.state.collectAsState()
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val reduceMotion = rememberReduceMotion()
    var queued by remember { mutableStateOf(false) }
    var scrolledToStart by remember { mutableStateOf(false) }

    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ReadAloudPlayer.play() }
    fun play() {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS) else ReadAloudPlayer.play()
    }

    LaunchedEffect(Unit) { ReadAloudPlayer.init(context) }
    StopReadAloudOnDispose()
    LaunchedEffect(utterances) {
        if (utterances.isEmpty()) return@LaunchedEffect
        if (!queued) {
            ReadAloudPlayer.setQueue(context, title, utterances, firstUtteranceOnPage(utterances, startPage))
            queued = true
            if (autoPlay) play()
        } else ReadAloudPlayer.updateQueue(utterances)
    }
    LaunchedEffect(items) {
        if (scrolledToStart || items.isEmpty()) return@LaunchedEffect
        val target = items.indexOfFirst { it is ReadItem.PageHeader && it.page >= startPage }
        if (target >= 0 || linesByPage.keys.any { it >= startPage }) {
            listState.scrollToItem(target.coerceAtLeast(0))
            scrolledToStart = true
        }
    }
    // Follow the sentence being read.
    LaunchedEffect(player.index, player.playing, items) {
        val cur = player.current ?: return@LaunchedEffect
        if (!player.playing) return@LaunchedEffect
        val target = items.indexOfFirst { it is ReadItem.Block && it.index == cur.block }
        if (target < 0) return@LaunchedEffect
        val visible = listState.layoutInfo.visibleItemsInfo.map { it.index }
        if (target !in visible.dropLast(1)) {
            if (reduceMotion) listState.scrollToItem(target) else listState.animateScrollToItem(target)
        }
    }

    fun close() {
        val first = items.getOrNull(listState.firstVisibleItemIndex)
        val page = when (first) {
            is ReadItem.PageHeader -> first.page
            is ReadItem.Block -> first.block.page
            null -> startPage
        }
        ReadAloudPlayer.stop()
        onClose(page)
    }
    BackHandler { if (showSettings) showSettings = false else close() }

    ReadingModeContent(
        title = title,
        items = items,
        loading = loading,
        prefs = prefs,
        player = player,
        showSettings = showSettings,
        listState = listState,
        pageImage = pageImage,
        actions = ReadingActions(
            onClose = { close() },
            onPrefs = { prefs = it; ReaderPrefs.save(context, it) },
            onToggleSettings = { showSettings = !showSettings },
            onPlayPause = { if (player.playing) ReadAloudPlayer.pause() else play() },
            onPrevious = { ReadAloudPlayer.previous() },
            onNext = { ReadAloudPlayer.next() },
            onRate = { ReadAloudPlayer.setRate(context, it) },
            onVoice = { ReadAloudPlayer.setVoice(context, it) },
            onTapBlock = { bi ->
                val i = utterances.indexOfFirst { it.block == bi }
                if (i >= 0) scope.launch { ReadAloudPlayer.seekTo(i) }
            },
            onRunOcr = onRunOcr,
        ),
    )
}

/** Stateless reading-mode screen (also used by the screenshot tests). */
@Composable
fun ReadingModeContent(
    title: String,
    items: List<ReadItem>,
    loading: Boolean,
    prefs: ReaderPrefs,
    player: ReadAloudState,
    showSettings: Boolean,
    listState: LazyListState = rememberLazyListState(),
    pageImage: (Int) -> ImageBitmap? = { null },
    actions: ReadingActions = ReadingActions(),
) {
    val c = readerColors(prefs.theme)
    val family = if (prefs.serif) FontFamily.Serif else FontFamily.SansSerif
    val current = player.current
    Column(Modifier.fillMaxSize().background(c.page)) {
        // Top bar
        Row(
            Modifier.fillMaxWidth().background(c.bar).statusBarsPadding().padding(horizontal = 4.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = actions.onClose, modifier = Modifier.size(48.dp)) {
                Icon(Icons.Rounded.Close, stringResource(R.string.reader_close), tint = c.ink)
            }
            Column(Modifier.weight(1f).padding(horizontal = 4.dp)) {
                Text(stringResource(R.string.reader_mode), color = Brand.Red, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Text(title, color = c.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
            IconButton(onClick = actions.onToggleSettings, modifier = Modifier.size(48.dp)) {
                Icon(Icons.Rounded.FormatSize, stringResource(R.string.reader_settings), tint = if (showSettings) Brand.Red else c.ink)
            }
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (items.isEmpty()) {
                Column(
                    Modifier.fillMaxSize().padding(32.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        stringResource(if (loading) R.string.reader_loading else R.string.reader_no_text),
                        color = c.muted, fontSize = 16.sp, fontFamily = family,
                    )
                    if (!loading) {
                        Spacer(Modifier.height(16.dp))
                        TextButton(onClick = actions.onRunOcr, modifier = Modifier.heightIn(min = 48.dp)) {
                            Text(stringResource(R.string.reader_run_ocr), color = Brand.Red, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            } else {
                LazyColumn(
                    state = listState,
                    contentPadding = PaddingValues(horizontal = 24.dp, vertical = 16.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    itemsIndexed(items, key = { _, it -> if (it is ReadItem.Block) "b${it.index}" else "p${(it as ReadItem.PageHeader).page}" }) { _, item ->
                        when (item) {
                            is ReadItem.PageHeader -> PageHeader(item.page, c, if (prefs.showImages) pageImage(item.page) else null)
                            is ReadItem.Block -> {
                                val b = item.block
                                val heading = b.kind == BlockKind.HEADING
                                val size = if (heading) prefs.fontSize * 1.3f else prefs.fontSize.toFloat()
                                val text: AnnotatedString = if (current != null && current.block == item.index) {
                                    buildAnnotatedString {
                                        append(b.text)
                                        addStyle(SpanStyle(background = c.highlight), current.start.coerceIn(0, b.text.length), current.end.coerceIn(0, b.text.length))
                                    }
                                } else AnnotatedString(b.text)
                                Text(
                                    text,
                                    style = TextStyle(
                                        color = c.ink,
                                        fontFamily = family,
                                        fontSize = size.sp,
                                        lineHeight = (size * prefs.lineSpacing).sp,
                                        fontWeight = if (heading) FontWeight.Bold else FontWeight.Normal,
                                    ),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable(role = Role.Button) { actions.onTapBlock(item.index) }
                                        .padding(vertical = if (heading) 12.dp else 8.dp)
                                        .then(if (heading) Modifier.semantics { heading() } else Modifier),
                                )
                            }
                        }
                    }
                }
            }
        }

        if (showSettings) SettingsPanel(prefs, player, c, actions)
        PlayerBar(player, c, actions, enabled = items.isNotEmpty())
    }
}

@Composable
private fun PageHeader(page: Int, c: ReaderColors, image: ImageBitmap?) {
    Column(Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(24.dp).height(3.dp).clip(CircleShape).background(Brand.gradient))
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.reader_page_n, page + 1), color = c.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
        if (image != null) {
            Spacer(Modifier.height(8.dp))
            Image(image, null, Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).border(1.dp, c.muted.copy(alpha = 0.3f), RoundedCornerShape(12.dp)))
        }
    }
}

@Composable
private fun PlayerBar(player: ReadAloudState, c: ReaderColors, actions: ReadingActions, enabled: Boolean) {
    Column(Modifier.fillMaxWidth().background(c.bar).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp)) {
        if (player.unavailable) {
            Text(stringResource(R.string.reader_tts_unavailable), color = c.muted, fontSize = 13.sp, modifier = Modifier.padding(bottom = 4.dp))
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            val rateText = String.format(Locale.ROOT, "%.2f", player.rate).trimEnd('0').trimEnd('.')
            val rateLabel = stringResource(R.string.reader_speed, rateText)
            TextButton(
                onClick = { actions.onRate(SpeechRates.next(player.rate)) },
                enabled = enabled,
                modifier = Modifier.heightIn(min = 48.dp).width(72.dp).semantics { contentDescription = rateLabel },
            ) { Text("$rateText×", color = c.ink, fontWeight = FontWeight.Bold) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = actions.onPrevious, enabled = enabled, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Rounded.SkipPrevious, stringResource(R.string.reader_previous), tint = c.ink)
                }
                Spacer(Modifier.width(8.dp))
                Box(
                    Modifier
                        .size(60.dp)
                        .clip(CircleShape)
                        .background(if (enabled && !player.unavailable) Brand.gradient else androidx.compose.ui.graphics.SolidColor(c.muted))
                        .clickable(enabled = enabled && !player.unavailable, role = Role.Button, onClick = actions.onPlayPause),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        if (player.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                        stringResource(if (player.playing) R.string.reader_pause else R.string.reader_play),
                        tint = Color.White, modifier = Modifier.size(32.dp),
                    )
                }
                Spacer(Modifier.width(8.dp))
                IconButton(onClick = actions.onNext, enabled = enabled, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Rounded.SkipNext, stringResource(R.string.reader_next), tint = c.ink)
                }
            }
            Spacer(Modifier.width(72.dp))
        }
    }
}

@Composable
private fun SettingsPanel(prefs: ReaderPrefs, player: ReadAloudState, c: ReaderColors, actions: ReadingActions) {
    Column(
        Modifier.fillMaxWidth().background(c.bar).padding(horizontal = 20.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            val smaller = stringResource(R.string.reader_font_smaller)
            val bigger = stringResource(R.string.reader_font_bigger)
            TextButton(
                onClick = { actions.onPrefs(prefs.copy(fontSize = (prefs.fontSize - 2).coerceAtLeast(ReaderPrefs.MIN_FONT))) },
                modifier = Modifier.size(48.dp).semantics { contentDescription = smaller },
            ) { Text("A", color = c.ink, fontSize = 14.sp) }
            Text("${prefs.fontSize}", color = c.muted, fontSize = 14.sp, modifier = Modifier.width(32.dp))
            TextButton(
                onClick = { actions.onPrefs(prefs.copy(fontSize = (prefs.fontSize + 2).coerceAtMost(ReaderPrefs.MAX_FONT))) },
                modifier = Modifier.size(48.dp).semantics { contentDescription = bigger },
            ) { Text("A", color = c.ink, fontSize = 22.sp, fontWeight = FontWeight.Bold) }
            Spacer(Modifier.weight(1f))
            Chip(stringResource(R.string.reader_serif), prefs.serif, c, FontFamily.Serif) { actions.onPrefs(prefs.copy(serif = true)) }
            Spacer(Modifier.width(6.dp))
            Chip(stringResource(R.string.reader_sans), !prefs.serif, c, FontFamily.SansSerif) { actions.onPrefs(prefs.copy(serif = false)) }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.reader_spacing), color = c.ink, fontSize = 14.sp, modifier = Modifier.width(110.dp))
            Slider(
                value = prefs.lineSpacing, onValueChange = { actions.onPrefs(prefs.copy(lineSpacing = it)) },
                valueRange = 1.2f..2.2f, steps = 4, modifier = Modifier.weight(1f),
                colors = SliderDefaults.colors(thumbColor = Brand.Red, activeTrackColor = Brand.Red),
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ThemeSwatch(ReaderTheme.LIGHT, stringResource(R.string.reader_theme_light), prefs, actions, Modifier.weight(1f))
            ThemeSwatch(ReaderTheme.SEPIA, stringResource(R.string.reader_theme_sepia), prefs, actions, Modifier.weight(1f))
            ThemeSwatch(ReaderTheme.DARK, stringResource(R.string.reader_theme_dark), prefs, actions, Modifier.weight(1f))
        }
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(stringResource(R.string.reader_images), color = c.ink, fontSize = 14.sp, modifier = Modifier.weight(1f))
            Switch(
                checked = prefs.showImages, onCheckedChange = { actions.onPrefs(prefs.copy(showImages = it)) },
                colors = SwitchDefaults.colors(checkedTrackColor = Brand.Red),
            )
        }
        VoicePicker(player, c, actions)
    }
}

@Composable
private fun Chip(label: String, selected: Boolean, c: ReaderColors, family: FontFamily, onClick: () -> Unit) {
    Box(
        Modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(24.dp))
            .background(if (selected) Brand.Red else Color.Transparent)
            .border(1.dp, if (selected) Brand.Red else c.muted, RoundedCornerShape(24.dp))
            .clickable(role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (selected) Color.White else c.ink, fontFamily = family, fontSize = 14.sp) }
}

@Composable
private fun ThemeSwatch(theme: ReaderTheme, label: String, prefs: ReaderPrefs, actions: ReadingActions, modifier: Modifier) {
    val sc = readerColors(theme)
    val selected = prefs.theme == theme
    Box(
        modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(sc.page)
            .border(if (selected) 2.dp else 1.dp, if (selected) Brand.Red else sc.muted, RoundedCornerShape(12.dp))
            .clickable(role = Role.RadioButton) { actions.onPrefs(prefs.copy(theme = theme)) },
        contentAlignment = Alignment.Center,
    ) { Text(label, color = sc.ink, fontSize = 14.sp, fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal) }
}

@Composable
private fun VoicePicker(player: ReadAloudState, c: ReaderColors, actions: ReadingActions) {
    var open by remember { mutableStateOf(false) }
    val autoLabel = stringResource(R.string.reader_voice_auto, player.language?.uppercase() ?: "—")
    val chosen = player.voices.firstOrNull { it.name == player.voiceName }?.label ?: autoLabel
    Box {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp))
                .clickable(role = Role.DropdownList) { open = true }.padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(stringResource(R.string.reader_voice), color = c.ink, fontSize = 14.sp, modifier = Modifier.width(110.dp))
            Text(chosen, color = c.muted, fontSize = 14.sp, maxLines = 1, modifier = Modifier.weight(1f))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(text = { Text(autoLabel) }, onClick = { open = false; actions.onVoice(null) })
            player.voices.take(60).forEach { v ->
                DropdownMenuItem(text = { Text(v.label) }, onClick = { open = false; actions.onVoice(v.name) })
            }
        }
    }
}
