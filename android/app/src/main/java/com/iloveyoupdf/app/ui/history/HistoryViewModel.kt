package com.iloveyoupdf.app.ui.history

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.iloveyoupdf.app.history.HistoryIndexWorker
import com.iloveyoupdf.app.history.HistoryItem
import com.iloveyoupdf.app.history.HistoryRepository
import com.iloveyoupdf.app.history.HistorySort
import com.iloveyoupdf.app.history.HistoryStore
import com.iloveyoupdf.app.history.HistoryTag
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Filter: everything, favourites, one folder or one tag. */
sealed interface HistoryFilter {
    data object All : HistoryFilter
    data object Favorites : HistoryFilter
    data class Folder(val name: String) : HistoryFilter
    data class Tag(val id: Long) : HistoryFilter
}

data class HistoryUiState(
    val query: String = "",
    val filter: HistoryFilter = HistoryFilter.All,
    val items: List<HistoryItem> = emptyList(),
    val folders: List<String> = emptyList(),
    val tags: List<HistoryTag> = emptyList(),
    val sort: HistorySort = HistorySort.RECENT,
    /** Ids picked in multi-select mode; empty = not selecting. */
    val selected: Set<Long> = emptySet(),
    /** Ids whose OCR indexing was asked for in this session. */
    val ocrQueued: Set<Long> = emptySet(),
) {
    val selecting: Boolean get() = selected.isNotEmpty()
}

class HistoryViewModel(app: Application) : AndroidViewModel(app) {
    private val store get() = HistoryStore.get(getApplication())
    private val _state = MutableStateFlow(HistoryUiState())
    val state: StateFlow<HistoryUiState> = _state

    init {
        HistoryIndexWorker.enqueue(app)
        refresh()
    }

    fun refresh() {
        val s = _state.value
        viewModelScope.launch {
            val (items, folders, tags) = withContext(Dispatchers.IO) {
                Triple(
                    store.list(
                        query = s.query,
                        folder = (s.filter as? HistoryFilter.Folder)?.name,
                        favoritesOnly = s.filter == HistoryFilter.Favorites,
                        sort = s.sort,
                        tagId = (s.filter as? HistoryFilter.Tag)?.id,
                    ),
                    store.folders(),
                    store.tags(),
                )
            }
            _state.update { st ->
                st.copy(items = items, folders = folders, tags = tags, selected = st.selected.intersect(items.map { it.id }.toSet()))
            }
        }
    }

    fun query(q: String) { _state.update { it.copy(query = q) }; refresh() }
    fun filter(f: HistoryFilter) { _state.update { it.copy(filter = f) }; refresh() }
    fun sort(s: HistorySort) { _state.update { it.copy(sort = s) }; refresh() }

    fun toggleSelect(item: HistoryItem) = _state.update {
        it.copy(selected = if (item.id in it.selected) it.selected - item.id else it.selected + item.id)
    }
    fun selectAll() = _state.update { it.copy(selected = it.items.map { i -> i.id }.toSet()) }
    fun clearSelection() = _state.update { it.copy(selected = emptySet()) }

    private fun io(block: () -> Unit) = viewModelScope.launch { withContext(Dispatchers.IO) { runCatching(block) }; refresh() }
    fun favorite(item: HistoryItem) = io { store.setFavorite(item.id, !item.favorite) }
    fun rename(item: HistoryItem, name: String) = io { store.rename(item.id, name) }
    fun createFolder(name: String) = io { store.createFolder(name) }

    fun move(ids: Set<Long>, folder: String) = io { store.bulk(ids) { move(it, folder) } }
    fun favoriteAll(ids: Set<Long>, favorite: Boolean) = io { store.bulk(ids) { setFavorite(it, favorite) } }
    fun setTag(ids: Set<Long>, tagId: Long, tagged: Boolean) = io { store.bulk(ids) { setTagged(it, tagId, tagged) } }

    fun delete(ids: Set<Long>, alsoFile: Boolean) = io {
        ids.mapNotNull { store.get(it) }.forEach { HistoryRepository.delete(getApplication(), it, alsoFile) }
        _state.update { it.copy(selected = emptySet()) }
    }

    fun moveToVault(ids: Set<Long>, deleteOriginal: Boolean) = io {
        ids.mapNotNull { store.get(it) }.forEach { runCatching { HistoryRepository.moveToVault(getApplication(), it, deleteOriginal) } }
        _state.update { it.copy(selected = emptySet()) }
    }

    fun indexWithOcr(item: HistoryItem) {
        HistoryIndexWorker.enqueueOcr(getApplication(), item.id)
        _state.update { it.copy(ocrQueued = it.ocrQueued + item.id) }
    }

    fun createTag(name: String, color: Long) = io { store.createTag(name, color) }
    fun renameTag(tag: HistoryTag, name: String) = io { store.renameTag(tag.id, name) }
    fun recolorTag(tag: HistoryTag, color: Long) = io { store.setTagColor(tag.id, color) }
    fun deleteTag(tag: HistoryTag) = io {
        store.deleteTag(tag.id)
        _state.update { if (it.filter == HistoryFilter.Tag(tag.id)) it.copy(filter = HistoryFilter.All) else it }
    }
}

/** Colours offered for tags (dots next to the tag's name, which carries the meaning). */
val TagColors: List<Long> = listOf(
    0xFFD6243A, // brand red, darkened for text contrast
    0xFF1B2539, // navy
    0xFF1E7A4F, // green
    0xFF9A5B00, // amber
    0xFF2F5FC4, // blue
    0xFF6E45B5, // purple
    0xFFB0306E, // pink
    0xFF5B6475, // slate
)
