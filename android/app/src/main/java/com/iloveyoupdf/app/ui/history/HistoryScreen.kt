package com.iloveyoupdf.app.ui.history

import android.net.Uri
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.automirrored.rounded.Sort
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CreateNewFolder
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.DocumentScanner
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.automirrored.rounded.Label
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.PictureAsPdf
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.SelectAll
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.history.HistoryItem
import com.iloveyoupdf.app.history.HistorySort
import com.iloveyoupdf.app.history.HistoryTag
import com.iloveyoupdf.app.ui.Brand
import java.text.DateFormat
import java.util.Date

/** Actions of "Meus PDFs"; every one has a no-op default so screenshots need only the state. */
data class HistoryActions(
    val onBack: () -> Unit = {},
    val onQuery: (String) -> Unit = {},
    val onFilter: (HistoryFilter) -> Unit = {},
    val onSort: (HistorySort) -> Unit = {},
    val onOpen: (HistoryItem) -> Unit = {},
    val onFavorite: (HistoryItem) -> Unit = {},
    val onRename: (HistoryItem, String) -> Unit = { _, _ -> },
    val onMove: (Set<Long>, String) -> Unit = { _, _ -> },
    val onDelete: (Set<Long>, Boolean) -> Unit = { _, _ -> },
    val onNewFolder: (String) -> Unit = {},
    val onToggleSelect: (HistoryItem) -> Unit = {},
    val onSelectAll: () -> Unit = {},
    val onClearSelection: () -> Unit = {},
    val onFavoriteAll: (Set<Long>, Boolean) -> Unit = { _, _ -> },
    val onSetTag: (Set<Long>, Long, Boolean) -> Unit = { _, _, _ -> },
    val onCreateTag: (String, Long) -> Unit = { _, _ -> },
    val onRenameTag: (HistoryTag, String) -> Unit = { _, _ -> },
    val onRecolorTag: (HistoryTag, Long) -> Unit = { _, _ -> },
    val onDeleteTag: (HistoryTag) -> Unit = {},
    val onOcr: (HistoryItem) -> Unit = {},
    val onMoveToVault: (Set<Long>, Boolean) -> Unit = { _, _ -> },
    val onOpenVault: () -> Unit = {},
)

@Composable
fun HistoryScreen(onBack: () -> Unit, onOpen: (Uri, String) -> Unit, onOpenVault: () -> Unit = {}) {
    val vm: HistoryViewModel = viewModel()
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.refresh() }
    HistoryContent(
        state,
        HistoryActions(
            onBack = onBack, onQuery = vm::query, onFilter = vm::filter, onSort = vm::sort,
            onOpen = { onOpen(Uri.parse(it.uri), it.name) }, onFavorite = vm::favorite, onRename = vm::rename,
            onMove = vm::move, onDelete = vm::delete, onNewFolder = vm::createFolder,
            onToggleSelect = vm::toggleSelect, onSelectAll = vm::selectAll, onClearSelection = vm::clearSelection,
            onFavoriteAll = vm::favoriteAll, onSetTag = vm::setTag, onCreateTag = vm::createTag,
            onRenameTag = vm::renameTag, onRecolorTag = vm::recolorTag, onDeleteTag = vm::deleteTag,
            onOcr = vm::indexWithOcr, onMoveToVault = vm::moveToVault, onOpenVault = onOpenVault,
        ),
    )
}

/** Stateless, for screenshots. */
@Composable
fun HistoryContent(state: HistoryUiState, actions: HistoryActions = HistoryActions()) {
    val scheme = MaterialTheme.colorScheme
    var renaming by remember { mutableStateOf<HistoryItem?>(null) }
    var moving by remember { mutableStateOf<Set<Long>?>(null) }
    var deleting by remember { mutableStateOf<Set<Long>?>(null) }
    var tagging by remember { mutableStateOf<Set<Long>?>(null) }
    var toVault by remember { mutableStateOf<Set<Long>?>(null) }
    var newFolder by remember { mutableStateOf(false) }
    var manageTags by remember { mutableStateOf(false) }
    var sortMenu by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        if (state.selecting) {
            Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = actions.onClearSelection) { Icon(Icons.Rounded.Close, stringResource(R.string.ilyp_org_clear_selection), tint = scheme.onBackground) }
                Text(
                    pluralStringResource(R.plurals.ilyp_org_selected, state.selected.size, state.selected.size),
                    style = MaterialTheme.typography.titleLarge, color = scheme.onBackground, modifier = Modifier.weight(1f),
                )
                IconButton(onClick = actions.onSelectAll) { Icon(Icons.Rounded.SelectAll, stringResource(R.string.ilyp_org_select_all), tint = scheme.primary) }
            }
        } else {
            Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = actions.onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_hist_back), tint = scheme.onBackground) }
                Text(stringResource(R.string.ilyp_hist_title), style = MaterialTheme.typography.titleLarge, color = scheme.onBackground, modifier = Modifier.weight(1f))
                IconButton(onClick = actions.onOpenVault) { Icon(Icons.Rounded.Lock, stringResource(R.string.ilyp_cofre_title), tint = scheme.primary) }
                Box {
                    IconButton(onClick = { sortMenu = true }) { Icon(Icons.AutoMirrored.Rounded.Sort, stringResource(R.string.ilyp_org_sort), tint = scheme.onBackground) }
                    DropdownMenu(sortMenu, { sortMenu = false }) {
                        HistorySort.entries.forEach { s ->
                            DropdownMenuItem(
                                text = { Text(stringResource(sortLabel(s)), color = if (s == state.sort) Brand.Red else scheme.onSurface) },
                                onClick = { sortMenu = false; actions.onSort(s) },
                                modifier = Modifier.semantics { selected = s == state.sort },
                            )
                        }
                    }
                }
                IconButton(onClick = { manageTags = true }) { Icon(Icons.AutoMirrored.Rounded.Label, stringResource(R.string.ilyp_org_tags), tint = scheme.onBackground) }
                IconButton(onClick = { newFolder = true }) { Icon(Icons.Rounded.CreateNewFolder, stringResource(R.string.ilyp_hist_new_folder), tint = scheme.primary) }
            }
        }
        OutlinedTextField(
            value = state.query, onValueChange = actions.onQuery, singleLine = true,
            leadingIcon = { Icon(Icons.Rounded.Search, null) },
            placeholder = { Text(stringResource(R.string.ilyp_hist_search_hint)) },
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val base = listOf<Pair<HistoryFilter, String>>(
                HistoryFilter.All to stringResource(R.string.ilyp_hist_all),
                HistoryFilter.Favorites to stringResource(R.string.ilyp_hist_favorites),
            ) + state.folders.map { HistoryFilter.Folder(it) to it }
            base.forEach { (f, label) -> BrandChip(state.filter == f, label, onClick = { actions.onFilter(f) }) }
            state.tags.forEach { tag ->
                BrandChip(state.filter == HistoryFilter.Tag(tag.id), tag.name, dot = Color(tag.color), onClick = { actions.onFilter(HistoryFilter.Tag(tag.id)) })
            }
        }
        if (state.items.isEmpty()) {
            Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    stringResource(if (state.query.isBlank()) R.string.ilyp_hist_empty else R.string.ilyp_hist_no_match),
                    color = scheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium,
                )
            }
        }
        LazyColumn(
            Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, if (state.selecting) 16.dp else 96.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(state.items, key = { it.id }) { item ->
                HistoryRow(
                    item, state, actions,
                    onRename = { renaming = item }, onMove = { moving = setOf(item.id) }, onDelete = { deleting = setOf(item.id) },
                    onTags = { tagging = setOf(item.id) }, onVault = { toVault = setOf(item.id) },
                )
            }
        }
        if (state.selecting) {
            val ids = state.selected
            val allFav = state.items.filter { it.id in ids }.all { it.favorite }
            Row(
                Modifier.fillMaxWidth().background(scheme.surface).navigationBarsPadding().padding(horizontal = 8.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceEvenly,
            ) {
                IconButton(onClick = { actions.onFavoriteAll(ids, !allFav) }) {
                    Icon(if (allFav) Icons.Rounded.Star else Icons.Rounded.StarBorder, stringResource(R.string.ilyp_hist_favorite), tint = Brand.Red)
                }
                IconButton(onClick = { moving = ids }) { Icon(Icons.Rounded.Folder, stringResource(R.string.ilyp_hist_move), tint = scheme.onSurface) }
                IconButton(onClick = { tagging = ids }) { Icon(Icons.AutoMirrored.Rounded.Label, stringResource(R.string.ilyp_org_tags), tint = scheme.onSurface) }
                IconButton(onClick = { toVault = ids }) { Icon(Icons.Rounded.Lock, stringResource(R.string.ilyp_org_to_vault), tint = scheme.onSurface) }
                IconButton(onClick = { deleting = ids }) { Icon(Icons.Rounded.Delete, stringResource(R.string.ilyp_hist_delete), tint = Brand.Red) }
            }
        }
    }

    renaming?.let { item -> TextDialog(R.string.ilyp_hist_rename, item.name, { renaming = null }) { actions.onRename(item, it); renaming = null } }
    if (newFolder) TextDialog(R.string.ilyp_hist_new_folder, "", { newFolder = false }) { actions.onNewFolder(it); newFolder = false }
    moving?.let { ids ->
        var custom by remember { mutableStateOf("") }
        val current = state.items.firstOrNull { it.id in ids }?.folder
        AlertDialog(
            onDismissRequest = { moving = null },
            title = { Text(stringResource(R.string.ilyp_hist_move)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    (listOf("") + state.folders).forEach { f ->
                        Text(
                            f.ifEmpty { stringResource(R.string.ilyp_hist_no_folder) },
                            color = if (ids.size == 1 && f == current) Brand.Red else scheme.onSurface,
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                                .clickable(role = Role.Button) { actions.onMove(ids, f); moving = null; actions.onClearSelection() }
                                .padding(14.dp),
                        )
                    }
                    OutlinedTextField(custom, { custom = it }, singleLine = true, label = { Text(stringResource(R.string.ilyp_hist_new_folder)) })
                }
            },
            confirmButton = {
                TextButton(onClick = { if (custom.isNotBlank()) { actions.onMove(ids, custom); actions.onClearSelection() }; moving = null }) {
                    Text(stringResource(R.string.ilyp_hist_ok))
                }
            },
            dismissButton = { TextButton(onClick = { moving = null }) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
        )
    }
    deleting?.let { ids ->
        val chosen = state.items.filter { it.id in ids }
        var alsoFile by remember { mutableStateOf(chosen.all { it.source == HistoryItem.SOURCE_GENERATED }) }
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(pluralStringResource(R.plurals.ilyp_org_delete_n, ids.size, ids.size)) },
            text = { CheckRow(alsoFile, { alsoFile = it }, stringResource(R.string.ilyp_hist_delete_file)) },
            confirmButton = { TextButton(onClick = { actions.onDelete(ids, alsoFile); deleting = null }) { Text(stringResource(R.string.ilyp_hist_delete), color = Brand.Red) } },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
        )
    }
    toVault?.let { ids ->
        var deleteOriginal by remember { mutableStateOf(true) }
        AlertDialog(
            onDismissRequest = { toVault = null },
            icon = { Icon(Icons.Rounded.Lock, null, tint = Brand.Red) },
            title = { Text(pluralStringResource(R.plurals.ilyp_org_to_vault_n, ids.size, ids.size)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(stringResource(R.string.ilyp_org_to_vault_body), style = MaterialTheme.typography.bodyMedium)
                    CheckRow(deleteOriginal, { deleteOriginal = it }, stringResource(R.string.ilyp_org_to_vault_delete_original))
                }
            },
            confirmButton = { TextButton(onClick = { actions.onMoveToVault(ids, deleteOriginal); toVault = null }) { Text(stringResource(R.string.ilyp_org_to_vault_confirm)) } },
            dismissButton = { TextButton(onClick = { toVault = null }) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
        )
    }
    tagging?.let { ids ->
        TagPickerDialog(state, ids, actions, onDismiss = { tagging = null })
    }
    if (manageTags) TagManagerDialog(state.tags, actions, onDismiss = { manageTags = false })
}

private fun sortLabel(s: HistorySort) = when (s) {
    HistorySort.RECENT -> R.string.ilyp_org_sort_recent
    HistorySort.OLDEST -> R.string.ilyp_org_sort_oldest
    HistorySort.NAME -> R.string.ilyp_org_sort_name
    HistorySort.SIZE -> R.string.ilyp_org_sort_size
    HistorySort.FAVORITES_FIRST -> R.string.ilyp_org_sort_favorites
}

@Composable
private fun BrandChip(selected: Boolean, label: String, dot: Color? = null, onClick: () -> Unit) {
    FilterChip(
        selected = selected, onClick = onClick, label = { Text(label) },
        leadingIcon = dot?.let { c -> { Box(Modifier.size(10.dp).clip(CircleShape).background(if (selected) Color.White else c)) } },
        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Brand.Red, selectedLabelColor = Color.White),
        modifier = Modifier.height(48.dp).padding(vertical = 4.dp),
    )
}

@Composable
private fun CheckRow(checked: Boolean, onChange: (Boolean) -> Unit, label: String) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(role = Role.Checkbox) { onChange(!checked) },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked, null, Modifier.padding(12.dp))
        Text(label)
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HistoryRow(
    item: HistoryItem, state: HistoryUiState, actions: HistoryActions,
    onRename: () -> Unit, onMove: () -> Unit, onDelete: () -> Unit, onTags: () -> Unit, onVault: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    var menu by remember { mutableStateOf(false) }
    val isSelected = item.id in state.selected
    val selectedDesc = stringResource(if (isSelected) R.string.ilyp_org_state_selected else R.string.ilyp_org_state_not_selected)
    val longLabel = stringResource(R.string.ilyp_org_select)
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp))
            .background(if (isSelected) scheme.primaryContainer else scheme.surface)
            .border(if (isSelected) 2.dp else 1.dp, if (isSelected) Brand.Red else scheme.outlineVariant, RoundedCornerShape(18.dp))
            .combinedClickable(
                onClick = { if (state.selecting) actions.onToggleSelect(item) else actions.onOpen(item) },
                onLongClick = { actions.onToggleSelect(item) },
                onLongClickLabel = longLabel,
            )
            .semantics { if (state.selecting) { selected = isSelected; stateDescription = selectedDesc } }
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (state.selecting) {
            Checkbox(isSelected, null)
            Spacer(Modifier.width(4.dp))
        } else {
            val lower = item.name.lowercase()
            val icon = when {
                lower.endsWith(".pdf") -> Icons.Rounded.PictureAsPdf
                item.mime?.startsWith("image/") == true || lower.endsWith(".jpg") || lower.endsWith(".png") -> Icons.Rounded.Image
                else -> Icons.Rounded.Description
            }
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(13.dp)).background(scheme.primaryContainer), contentAlignment = Alignment.Center) {
                Icon(icon, null, tint = scheme.primary)
            }
            Spacer(Modifier.width(12.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(item.name, style = MaterialTheme.typography.titleSmall, color = scheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(2.dp))
            val meta = listOfNotNull(
                DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(item.openedAt)),
                item.folder.ifEmpty { null },
                if (item.sizeBytes > 0) formatSize(item.sizeBytes) else null,
                if (item.source == HistoryItem.SOURCE_GENERATED) stringResource(R.string.ilyp_hist_generated) else null,
            ).joinToString(" · ")
            Text(meta, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val tags = state.tags.filter { it.id in item.tagIds }
            if (tags.isNotEmpty() || item.needsOcr) {
                Spacer(Modifier.height(4.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    tags.take(3).forEach { t ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(8.dp).clip(CircleShape).background(Color(t.color)))
                            Spacer(Modifier.width(4.dp))
                            Text(t.name, style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant, maxLines = 1)
                        }
                    }
                    if (item.needsOcr) {
                        Text(
                            stringResource(if (item.id in state.ocrQueued) R.string.ilyp_org_ocr_running else R.string.ilyp_org_no_text),
                            style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
        if (!state.selecting) {
            IconButton(onClick = { actions.onFavorite(item) }) {
                Icon(
                    if (item.favorite) Icons.Rounded.Star else Icons.Rounded.StarBorder,
                    stringResource(R.string.ilyp_hist_favorite), tint = if (item.favorite) Brand.Red else scheme.onSurfaceVariant,
                )
            }
            Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, stringResource(R.string.ilyp_hist_more), tint = scheme.onSurfaceVariant) }
                DropdownMenu(menu, { menu = false }) {
                    val ctx = androidx.compose.ui.platform.LocalContext.current
                    val mime = item.mime ?: com.iloveyoupdf.app.share.ShareIntents.mimeFor(item.name)
                    DropdownMenuItem({ Text(stringResource(R.string.ilyp_share)) }, {
                        menu = false
                        com.iloveyoupdf.app.share.ShareIntents.shareUris(ctx, listOf(Uri.parse(item.uri)), mime)
                    }, leadingIcon = { Icon(Icons.Rounded.Share, null) })
                    DropdownMenuItem({ Text(stringResource(R.string.ilyp_open_with)) }, {
                        menu = false
                        com.iloveyoupdf.app.share.ShareIntents.openWith(ctx, Uri.parse(item.uri), mime)
                    }, leadingIcon = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, null) })
                    DropdownMenuItem({ Text(stringResource(R.string.ilyp_hist_rename)) }, { menu = false; onRename() }, leadingIcon = { Icon(Icons.Rounded.Edit, null) })
                    DropdownMenuItem({ Text(stringResource(R.string.ilyp_hist_move)) }, { menu = false; onMove() }, leadingIcon = { Icon(Icons.Rounded.Folder, null) })
                    DropdownMenuItem({ Text(stringResource(R.string.ilyp_org_tags)) }, { menu = false; onTags() }, leadingIcon = { Icon(Icons.AutoMirrored.Rounded.Label, null) })
                    if (item.needsOcr && item.id !in state.ocrQueued) {
                        DropdownMenuItem({ Text(stringResource(R.string.ilyp_org_index_ocr)) }, { menu = false; actions.onOcr(item) }, leadingIcon = { Icon(Icons.Rounded.DocumentScanner, null) })
                    }
                    DropdownMenuItem({ Text(stringResource(R.string.ilyp_org_to_vault)) }, { menu = false; onVault() }, leadingIcon = { Icon(Icons.Rounded.Lock, null) })
                    DropdownMenuItem({ Text(stringResource(R.string.ilyp_hist_delete)) }, { menu = false; onDelete() }, leadingIcon = { Icon(Icons.Rounded.Delete, null, tint = Brand.Red) })
                }
            }
        }
    }
}

/** Ticks the tags of the chosen files; a tag already on every one starts ticked. */
@Composable
private fun TagPickerDialog(state: HistoryUiState, ids: Set<Long>, actions: HistoryActions, onDismiss: () -> Unit) {
    val chosen = state.items.filter { it.id in ids }
    var creating by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.ilyp_org_tags)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                if (state.tags.isEmpty()) Text(stringResource(R.string.ilyp_org_tags_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
                state.tags.forEach { tag ->
                    val on = chosen.isNotEmpty() && chosen.all { tag.id in it.tagIds }
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                            .clickable(role = Role.Checkbox) { actions.onSetTag(ids, tag.id, !on) },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(on, null, Modifier.padding(12.dp))
                        Box(Modifier.size(12.dp).clip(CircleShape).background(Color(tag.color)))
                        Spacer(Modifier.width(8.dp))
                        Text(tag.name)
                    }
                }
                TextButton(onClick = { creating = true }) { Text(stringResource(R.string.ilyp_org_tag_new)) }
            }
        },
        confirmButton = { TextButton(onClick = { onDismiss(); actions.onClearSelection() }) { Text(stringResource(R.string.ilyp_hist_ok)) } },
    )
    if (creating) TagEditDialog(null, onDismiss = { creating = false }) { name, color -> actions.onCreateTag(name, color); creating = false }
}

@Composable
private fun TagManagerDialog(tags: List<HistoryTag>, actions: HistoryActions, onDismiss: () -> Unit) {
    var editing by remember { mutableStateOf<HistoryTag?>(null) }
    var creating by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.ilyp_org_tags)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                if (tags.isEmpty()) Text(stringResource(R.string.ilyp_org_tags_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
                tags.forEach { tag ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(12.dp).clip(CircleShape).background(Color(tag.color)))
                        Spacer(Modifier.width(10.dp))
                        Text(tag.name, Modifier.weight(1f))
                        IconButton(onClick = { editing = tag }) { Icon(Icons.Rounded.Edit, stringResource(R.string.ilyp_org_tag_edit, tag.name)) }
                        IconButton(onClick = { actions.onDeleteTag(tag) }) { Icon(Icons.Rounded.Delete, stringResource(R.string.ilyp_org_tag_delete, tag.name), tint = Brand.Red) }
                    }
                }
                TextButton(onClick = { creating = true }) { Text(stringResource(R.string.ilyp_org_tag_new)) }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.ilyp_hist_ok)) } },
    )
    editing?.let { tag ->
        TagEditDialog(tag, onDismiss = { editing = null }) { name, color ->
            if (name != tag.name) actions.onRenameTag(tag, name)
            if (color != tag.color) actions.onRecolorTag(tag, color)
            editing = null
        }
    }
    if (creating) TagEditDialog(null, onDismiss = { creating = false }) { name, color -> actions.onCreateTag(name, color); creating = false }
}

@Composable
internal fun TagEditDialog(tag: HistoryTag?, onDismiss: () -> Unit, onOk: (String, Long) -> Unit) {
    var name by remember { mutableStateOf(tag?.name.orEmpty()) }
    var color by remember { mutableStateOf(tag?.color ?: TagColors.first()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (tag == null) R.string.ilyp_org_tag_new else R.string.ilyp_org_tag_edit_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(name, { name = it }, singleLine = true, label = { Text(stringResource(R.string.ilyp_org_tag_name)) },
                    placeholder = { Text(stringResource(R.string.ilyp_org_tag_hint)) })
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    TagColors.forEachIndexed { i, c ->
                        val picked = c == color
                        val desc = stringResource(R.string.ilyp_org_tag_color_n, i + 1)
                        Box(
                            Modifier.size(48.dp).clip(CircleShape).clickable(role = Role.RadioButton) { color = c }
                                .semantics { contentDescription = desc; selected = picked },
                            contentAlignment = Alignment.Center,
                        ) {
                            Box(
                                Modifier.size(if (picked) 34.dp else 28.dp).clip(CircleShape).background(Color(c))
                                    .then(if (picked) Modifier.border(3.dp, MaterialTheme.colorScheme.onSurface, CircleShape) else Modifier),
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { if (name.isNotBlank()) onOk(name.trim(), color) else onDismiss() }) { Text(stringResource(R.string.ilyp_hist_ok)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
    )
}

@Composable
private fun TextDialog(title: Int, initial: String, onDismiss: () -> Unit, onOk: (String) -> Unit) {
    var text by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(title)) },
        text = { OutlinedTextField(text, { text = it }, singleLine = true) },
        confirmButton = { TextButton(onClick = { if (text.isNotBlank()) onOk(text.trim()) else onDismiss() }) { Text(stringResource(R.string.ilyp_hist_ok)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
    )
}

internal fun formatSize(bytes: Long): String = when {
    bytes >= 1_048_576 -> String.format(java.util.Locale.getDefault(), "%.1f MB", bytes / 1_048_576.0)
    bytes >= 1024 -> "${bytes / 1024} KB"
    else -> "$bytes B"
}
