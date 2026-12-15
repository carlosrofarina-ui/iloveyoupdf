package com.iloveyoupdf.app.ui.history

import android.app.Application
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CreateNewFolder
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.PictureAsPdf
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material.icons.rounded.Description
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.history.HistoryItem
import com.iloveyoupdf.app.history.HistoryRepository
import com.iloveyoupdf.app.history.HistoryStore
import com.iloveyoupdf.app.ui.Brand
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

/** Filter: everything, favourites, or one folder. */
sealed interface HistoryFilter {
    data object All : HistoryFilter
    data object Favorites : HistoryFilter
    data class Folder(val name: String) : HistoryFilter
}

data class HistoryUiState(
    val query: String = "",
    val filter: HistoryFilter = HistoryFilter.All,
    val items: List<HistoryItem> = emptyList(),
    val folders: List<String> = emptyList(),
)

class HistoryViewModel(app: Application) : AndroidViewModel(app) {
    private val store get() = HistoryStore.get(getApplication())
    private val _state = MutableStateFlow(HistoryUiState())
    val state: StateFlow<HistoryUiState> = _state

    init { refresh() }

    fun refresh() {
        val s = _state.value
        viewModelScope.launch {
            val (items, folders) = withContext(Dispatchers.IO) {
                // index whatever is still missing text, a few at a time
                store.unindexed(10).forEach { runCatching { HistoryRepository.index(getApplication(), it.id) } }
                store.list(
                    query = s.query,
                    folder = (s.filter as? HistoryFilter.Folder)?.name,
                    favoritesOnly = s.filter == HistoryFilter.Favorites,
                ) to store.folders()
            }
            _state.update { it.copy(items = items, folders = folders) }
        }
    }

    fun query(q: String) { _state.update { it.copy(query = q) }; refresh() }
    fun filter(f: HistoryFilter) { _state.update { it.copy(filter = f) }; refresh() }

    private fun io(block: () -> Unit) = viewModelScope.launch { withContext(Dispatchers.IO) { block() }; refresh() }
    fun favorite(item: HistoryItem) = io { store.setFavorite(item.id, !item.favorite) }
    fun rename(item: HistoryItem, name: String) = io { store.rename(item.id, name) }
    fun move(item: HistoryItem, folder: String) = io { store.move(item.id, folder) }
    fun createFolder(name: String) = io { store.createFolder(name) }
    fun delete(item: HistoryItem, alsoFile: Boolean) = io { HistoryRepository.delete(getApplication(), item, alsoFile) }
}

@Composable
fun HistoryScreen(onBack: () -> Unit, onOpen: (Uri, String) -> Unit) {
    val vm: HistoryViewModel = viewModel()
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.refresh() }
    HistoryContent(
        state, onBack = onBack, onQuery = vm::query, onFilter = vm::filter,
        onOpen = { onOpen(Uri.parse(it.uri), it.name) }, onFavorite = vm::favorite,
        onRename = vm::rename, onMove = vm::move, onDelete = vm::delete, onNewFolder = vm::createFolder,
    )
}

/** Stateless, for screenshots. */
@Composable
fun HistoryContent(
    state: HistoryUiState,
    onBack: () -> Unit = {},
    onQuery: (String) -> Unit = {},
    onFilter: (HistoryFilter) -> Unit = {},
    onOpen: (HistoryItem) -> Unit = {},
    onFavorite: (HistoryItem) -> Unit = {},
    onRename: (HistoryItem, String) -> Unit = { _, _ -> },
    onMove: (HistoryItem, String) -> Unit = { _, _ -> },
    onDelete: (HistoryItem, Boolean) -> Unit = { _, _ -> },
    onNewFolder: (String) -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    var renaming by remember { mutableStateOf<HistoryItem?>(null) }
    var moving by remember { mutableStateOf<HistoryItem?>(null) }
    var deleting by remember { mutableStateOf<HistoryItem?>(null) }
    var newFolder by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_hist_back), tint = scheme.onBackground) }
            Text(stringResource(R.string.ilyp_hist_title), style = MaterialTheme.typography.titleLarge, color = scheme.onBackground, modifier = Modifier.weight(1f))
            IconButton(onClick = { newFolder = true }) { Icon(Icons.Rounded.CreateNewFolder, stringResource(R.string.ilyp_hist_new_folder), tint = scheme.primary) }
        }
        OutlinedTextField(
            value = state.query, onValueChange = onQuery, singleLine = true,
            leadingIcon = { Icon(Icons.Rounded.Search, null) },
            placeholder = { Text(stringResource(R.string.ilyp_hist_search_hint)) },
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val chips = listOf<Pair<HistoryFilter, String>>(
                HistoryFilter.All to stringResource(R.string.ilyp_hist_all),
                HistoryFilter.Favorites to stringResource(R.string.ilyp_hist_favorites),
            ) + state.folders.map { HistoryFilter.Folder(it) to it }
            chips.forEach { (f, label) ->
                FilterChip(
                    selected = state.filter == f, onClick = { onFilter(f) }, label = { Text(label) },
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Brand.Red, selectedLabelColor = Color.White),
                )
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
        LazyColumn(contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(state.items, key = { it.id }) { item ->
                HistoryRow(item, onOpen, onFavorite, { renaming = item }, { moving = item }, { deleting = item })
            }
        }
    }

    renaming?.let { item -> TextDialog(R.string.ilyp_hist_rename, item.name, { renaming = null }) { onRename(item, it); renaming = null } }
    if (newFolder) TextDialog(R.string.ilyp_hist_new_folder, "", { newFolder = false }) { onNewFolder(it); newFolder = false }
    moving?.let { item ->
        var custom by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { moving = null },
            title = { Text(stringResource(R.string.ilyp_hist_move)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    (listOf("") + state.folders).forEach { f ->
                        Text(
                            f.ifEmpty { stringResource(R.string.ilyp_hist_no_folder) },
                            color = if (f == item.folder) Brand.Red else scheme.onSurface,
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { onMove(item, f); moving = null }.padding(10.dp),
                        )
                    }
                    OutlinedTextField(custom, { custom = it }, singleLine = true, label = { Text(stringResource(R.string.ilyp_hist_new_folder)) })
                }
            },
            confirmButton = { TextButton(onClick = { if (custom.isNotBlank()) onMove(item, custom); moving = null }) { Text(stringResource(R.string.ilyp_hist_ok)) } },
            dismissButton = { TextButton(onClick = { moving = null }) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
        )
    }
    deleting?.let { item ->
        var alsoFile by remember { mutableStateOf(item.source == HistoryItem.SOURCE_GENERATED) }
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(stringResource(R.string.ilyp_hist_delete_title)) },
            text = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(alsoFile, { alsoFile = it })
                    Text(stringResource(R.string.ilyp_hist_delete_file))
                }
            },
            confirmButton = { TextButton(onClick = { onDelete(item, alsoFile); deleting = null }) { Text(stringResource(R.string.ilyp_hist_delete), color = Brand.Red) } },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(stringResource(R.string.ilyp_hist_cancel)) } },
        )
    }
}

@Composable
private fun HistoryRow(
    item: HistoryItem, onOpen: (HistoryItem) -> Unit, onFavorite: (HistoryItem) -> Unit,
    onRename: () -> Unit, onMove: () -> Unit, onDelete: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    var menu by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, RoundedCornerShape(18.dp))
            .clickable { onOpen(item) }.padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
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
        }
        IconButton(onClick = { onFavorite(item) }) {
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
                    com.iloveyoupdf.app.share.ShareIntents.shareUris(ctx, listOf(android.net.Uri.parse(item.uri)), mime)
                }, leadingIcon = { Icon(Icons.Rounded.Share, null) })
                DropdownMenuItem({ Text(stringResource(R.string.ilyp_open_with)) }, {
                    menu = false
                    com.iloveyoupdf.app.share.ShareIntents.openWith(ctx, android.net.Uri.parse(item.uri), mime)
                }, leadingIcon = { Icon(Icons.AutoMirrored.Rounded.OpenInNew, null) })
                DropdownMenuItem({ Text(stringResource(R.string.ilyp_hist_rename)) }, { menu = false; onRename() }, leadingIcon = { Icon(Icons.Rounded.Edit, null) })
                DropdownMenuItem({ Text(stringResource(R.string.ilyp_hist_move)) }, { menu = false; onMove() }, leadingIcon = { Icon(Icons.Rounded.Folder, null) })
                DropdownMenuItem({ Text(stringResource(R.string.ilyp_hist_delete)) }, { menu = false; onDelete() }, leadingIcon = { Icon(Icons.Rounded.Delete, null, tint = Brand.Red) })
            }
        }
    }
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
