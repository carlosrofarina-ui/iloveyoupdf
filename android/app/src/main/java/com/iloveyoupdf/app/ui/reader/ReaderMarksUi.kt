package com.iloveyoupdf.app.ui.reader

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.BookmarkBorder
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.History
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.reader.OutlineEntry
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.IlypTheme
import com.iloveyoupdf.app.ui.LocalIlypDark

/** Everything the "Marcadores" panel shows. Pages are zero-based; the UI shows them one-based. */
data class ReaderMarksState(
    val currentPage: Int,
    val bookmarks: List<Int>,
    val outline: List<OutlineEntry>,
    val initialTab: Int = 0
)

/** Bottom sheet opened from the reader's "Marcadores" button. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReaderMarksSheet(
    dark: Boolean,
    state: ReaderMarksState,
    onToggleCurrent: () -> Unit,
    onJump: (Int) -> Unit,
    onDismiss: () -> Unit
) {
    IlypTheme(dark) {
        ModalBottomSheet(
            onDismissRequest = onDismiss,
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = false),
            containerColor = if (dark) Brand.Night else Brand.Paper
        ) {
            ReaderMarksPanel(state, onToggleCurrent, onJump = { onJump(it); onDismiss() })
        }
    }
}

/** Stateless panel content (also used by the Roborazzi captures). */
@Composable
fun ReaderMarksPanel(
    state: ReaderMarksState,
    onToggleCurrent: () -> Unit,
    onJump: (Int) -> Unit,
    modifier: Modifier = Modifier
) {
    val dark = LocalIlypDark.current
    val ink = if (dark) Color.White else Brand.Navy
    val soft = ink.copy(alpha = 0.72f) // still ≥ 4.5:1 on Paper / Night
    var tab by remember { mutableIntStateOf(state.initialTab) }
    val marked = state.currentPage in state.bookmarks

    Column(modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = 12.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    stringResource(R.string.ilyp_reader_marks),
                    style = MaterialTheme.typography.titleLarge, color = ink,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.semantics { heading() }
                )
                Text(
                    stringResource(R.string.ilyp_reader_current_page, state.currentPage + 1),
                    style = MaterialTheme.typography.bodyMedium, color = soft
                )
            }
            val label = stringResource(if (marked) R.string.ilyp_reader_bookmark_remove else R.string.ilyp_reader_bookmark_add)
            OutlinedButton(
                onClick = onToggleCurrent,
                modifier = Modifier.heightIn(min = 48.dp).semantics { contentDescription = label },
                border = BorderStroke(1.5.dp, Brand.Red),
                shape = RoundedCornerShape(24.dp)
            ) {
                Icon(
                    if (marked) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder, null,
                    tint = Brand.Red, modifier = Modifier.size(20.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(label, color = ink, maxLines = 1)
            }
        }

        TabRow(
            selectedTabIndex = tab,
            containerColor = Color.Transparent,
            contentColor = Brand.Red,
            modifier = Modifier.padding(top = 8.dp)
        ) {
            Tab(selected = tab == 0, onClick = { tab = 0 }, modifier = Modifier.heightIn(min = 48.dp),
                text = { Text("${stringResource(R.string.ilyp_reader_bookmarks_tab)} (${state.bookmarks.size})", color = ink) })
            Tab(selected = tab == 1, onClick = { tab = 1 }, modifier = Modifier.heightIn(min = 48.dp),
                text = { Text(stringResource(R.string.ilyp_reader_outline_tab), color = ink) })
        }

        if (tab == 0) {
            if (state.bookmarks.isEmpty()) Empty(stringResource(R.string.ilyp_reader_bookmarks_empty), soft)
            else LazyColumn(Modifier.heightIn(max = 420.dp)) {
                items(state.bookmarks) { p ->
                    MarkRow(
                        title = stringResource(R.string.ilyp_reader_page_n, p + 1),
                        trailing = null, depth = 0, ink = ink, soft = soft,
                        current = p == state.currentPage, leadingBookmark = true,
                        onClick = { onJump(p) }
                    )
                }
            }
        } else {
            if (state.outline.isEmpty()) Empty(stringResource(R.string.ilyp_reader_outline_empty), soft)
            else LazyColumn(Modifier.heightIn(max = 420.dp)) {
                items(state.outline) { e ->
                    MarkRow(
                        title = e.title, trailing = "${e.pageIndex + 1}", depth = e.depth,
                        ink = ink, soft = soft, current = false, leadingBookmark = false,
                        onClick = { onJump(e.pageIndex) }
                    )
                }
            }
        }
    }
}

@Composable
private fun MarkRow(
    title: String,
    trailing: String?,
    depth: Int,
    ink: Color,
    soft: Color,
    current: Boolean,
    leadingBookmark: Boolean,
    onClick: () -> Unit
) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(start = 20.dp + (depth.coerceAtMost(4) * 16).dp, end = 20.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (leadingBookmark) {
            Box(
                Modifier.size(32.dp).background(if (current) Brand.gradient else androidx.compose.ui.graphics.SolidColor(Brand.Red.copy(alpha = 0.12f)), CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Rounded.Bookmark, null, Modifier.size(18.dp), if (current) Color.White else Brand.Red)
            }
            Spacer(Modifier.width(14.dp))
        }
        Text(
            title,
            color = ink,
            style = if (depth == 0) MaterialTheme.typography.bodyLarge else MaterialTheme.typography.bodyMedium,
            fontWeight = if (depth == 0) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 2, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
        )
        if (trailing != null) Text(trailing, color = soft, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun Empty(text: String, color: Color) {
    Text(text, color = color, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(24.dp))
}

/**
 * "Continuar na página N": a small brand card shown over the reader when the document is reopened.
 * It never jumps on its own — the reader stays where it opened until the user taps it.
 */
@Composable
fun ResumePrompt(
    page: Int,
    dark: Boolean,
    onResume: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    IlypTheme(dark) {
        val label = stringResource(R.string.ilyp_reader_resume, page + 1)
        Surface(
            modifier = modifier,
            shape = RoundedCornerShape(28.dp),
            color = if (dark) Brand.NightCard else Color.White,
            shadowElevation = 6.dp
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 6.dp, end = 2.dp)) {
                Row(
                    Modifier
                        .heightIn(min = 48.dp)
                        .clickable(role = Role.Button, onClick = onResume)
                        .padding(horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Box(Modifier.size(32.dp).background(Brand.gradient, CircleShape), contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.History, null, Modifier.size(18.dp), Color.White)
                    }
                    Text(label, color = if (dark) Color.White else Brand.Navy, fontWeight = FontWeight.SemiBold)
                }
                IconButton(onClick = onDismiss, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_reader_resume_dismiss),
                        tint = (if (dark) Color.White else Brand.Navy).copy(alpha = 0.72f))
                }
            }
        }
    }
}
