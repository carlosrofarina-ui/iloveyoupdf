package com.iloveyoupdf.app.ui.relaysend

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.iloveyoupdf.app.api.UploadFile
import com.iloveyoupdf.app.relaysend.RelayLink
import com.iloveyoupdf.app.relaysend.RelaySender
import com.iloveyoupdf.app.relaysend.RelaySettings
import com.iloveyoupdf.app.relaysend.RelayTarget
import com.iloveyoupdf.app.relaysend.SendResult
import com.iloveyoupdf.app.ui.ResultFiles
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** A picked file, shown in the list before sending. */
data class PickedFile(val uri: Uri?, val name: String, val mime: String, val size: Long)

data class SendState(
    val files: List<PickedFile> = emptyList(),
    val target: RelayTarget? = null,
    /** what the user typed in the code field */
    val typed: String = "",
    val badCode: Boolean = false,
    val sending: Boolean = false,
    val sentCount: Int = 0,
    val result: SendResult? = null,
    val server: String = RelayLink.OFFICIAL,
)

class SendToComputerViewModel(app: Application) : AndroidViewModel(app) {
    private val _state = MutableStateFlow(SendState(server = RelaySettings.primary(app)))
    val state: StateFlow<SendState> = _state

    fun addFiles(uris: List<Uri>) = viewModelScope.launch {
        val app = getApplication<Application>()
        val picked = withContext(Dispatchers.IO) {
            uris.mapNotNull { u -> runCatching { ResultFiles.upload(app, u).let { PickedFile(u, it.name, it.mime, it.size) } }.getOrNull() }
        }
        _state.update { s -> s.copy(files = (s.files + picked).distinctBy { it.uri }.take(RelaySender.MAX_FILES), result = null) }
    }

    fun remove(f: PickedFile) = _state.update { it.copy(files = it.files - f, result = null) }

    /** From the QR scanner (the link) or the code field. */
    fun useCode(raw: String) {
        val t = RelayLink.parse(raw, RelaySettings.servers(getApplication()))
        _state.update { it.copy(target = t, badCode = t == null && raw.isNotBlank(), typed = if (t == null) raw else it.typed, result = null) }
    }

    fun type(raw: String) = _state.update { it.copy(typed = raw, badCode = false) }

    fun clearTarget() = _state.update { it.copy(target = null, typed = "", result = null) }

    fun setServer(url: String): Boolean {
        val ok = RelaySettings.setPrimary(getApplication(), url)
        if (ok) _state.update { it.copy(server = RelaySettings.primary(getApplication())) }
        return ok
    }

    fun send() {
        val s = _state.value
        val target = s.target ?: return
        if (s.files.isEmpty() || s.sending) return
        val app = getApplication<Application>()
        viewModelScope.launch {
            _state.update { it.copy(sending = true, sentCount = 0, result = null) }
            val result = withContext(Dispatchers.IO) {
                val uploads = s.files.mapNotNull { f -> f.uri?.let { u -> UploadFile(f.name, f.mime, f.size) { app.contentResolver.openInputStream(u) ?: error("open") } } }
                RelaySender().send(target, uploads) { n -> _state.update { it.copy(sentCount = n) } }
            }
            _state.update { it.copy(sending = false, result = result, files = if (result is SendResult.Sent) emptyList() else it.files) }
        }
    }
}
