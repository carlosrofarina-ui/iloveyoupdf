package com.iloveyoupdf.app.reader

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import java.util.Locale

/** An installed, offline voice the user can pick. */
data class VoiceOption(val name: String, val label: String, val language: String)

data class ReadAloudState(
    val title: String = "",
    val utterances: List<Utterance> = emptyList(),
    val index: Int = 0,
    val playing: Boolean = false,
    val rate: Float = 1f,
    val ready: Boolean = false,
    /** True when the device has no usable text-to-speech engine. */
    val unavailable: Boolean = false,
    val voices: List<VoiceOption> = emptyList(),
    val voiceName: String? = null,
    val language: String? = null,
) {
    val current: Utterance? get() = utterances.getOrNull(index)
    val active: Boolean get() = utterances.isNotEmpty()
}

/**
 * Process-wide player around Android's [TextToSpeech] (offline, installed voices only).
 * The reading screen drives it; [ReadAloudService] mirrors it in a media notification so it keeps
 * speaking in the background. Nothing leaves the phone.
 */
object ReadAloudPlayer {
    private val _state = MutableStateFlow(ReadAloudState())
    val state: StateFlow<ReadAloudState> = _state

    private var tts: TextToSpeech? = null
    private var appContext: Context? = null
    private var pendingPlay = false

    fun init(context: Context) {
        if (tts != null) return
        val app = context.applicationContext
        appContext = app
        val prefs = ReaderPrefs.load(app)
        _state.update { it.copy(rate = prefs.rate, voiceName = prefs.voice) }
        tts = runCatching {
            TextToSpeech(app) { status ->
                if (status == TextToSpeech.SUCCESS) onReady() else _state.update { it.copy(unavailable = true) }
            }
        }.getOrElse { _state.update { s -> s.copy(unavailable = true) }; null }
        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) = advance(utteranceId)
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = advance(utteranceId)
        })
    }

    private fun onReady() {
        val engine = tts ?: return
        val voices = runCatching { engine.voices.orEmpty() }.getOrDefault(emptySet())
            .filter { !it.isNetworkConnectionRequired && TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty() }
            .sortedWith(compareBy<Voice>({ it.locale.language !in PREFERRED }, { it.locale.displayName }, { it.name }))
            .map { VoiceOption(it.name, "${it.locale.displayName} · ${it.name.substringAfterLast('-').take(12)}", it.locale.language) }
        _state.update { it.copy(ready = true, voices = voices) }
        applyVoice()
        engine.setSpeechRate(_state.value.rate)
        if (pendingPlay) { pendingPlay = false; play() }
    }

    /** Loads a new text; detects pt/es/en for the default voice. */
    fun setQueue(context: Context, title: String, utterances: List<Utterance>, start: Int) {
        init(context)
        val sample = utterances.take(40).joinToString(" ") { it.text }
        val lang = LanguageGuess.guess(sample)
        val keepIndex = _state.value.utterances == utterances
        _state.update {
            it.copy(title = title, utterances = utterances, language = lang,
                index = if (keepIndex) it.index else start.coerceIn(0, (utterances.size - 1).coerceAtLeast(0)))
        }
        applyVoice()
    }

    /** Replaces the text without moving the reading position (pages finished loading). */
    fun updateQueue(utterances: List<Utterance>) {
        val s = _state.value
        if (!s.active || utterances.isEmpty()) return
        val cur = s.current
        val idx = cur?.let { c -> utterances.indexOfFirst { it.page == c.page && it.text == c.text } }?.takeIf { it >= 0 } ?: s.index
        _state.update { it.copy(utterances = utterances, index = idx.coerceIn(0, utterances.size - 1)) }
    }

    private fun applyVoice() {
        val engine = tts ?: return
        if (!_state.value.ready) return
        val s = _state.value
        val chosen = s.voiceName?.let { n -> runCatching { engine.voices?.firstOrNull { it.name == n } }.getOrNull() }
        if (chosen != null) runCatching { engine.voice = chosen }
        else s.language?.let { l ->
            val locale = when (l) { "pt" -> Locale("pt", "BR"); "es" -> Locale("es"); else -> Locale.ENGLISH }
            runCatching { engine.language = locale }
        }
    }

    fun play() {
        val ctx = appContext ?: return
        val s = _state.value
        if (!s.active) return
        if (!s.ready) { pendingPlay = true; return }
        _state.update { it.copy(playing = true) }
        runCatching { ContextCompat.startForegroundService(ctx, Intent(ctx, ReadAloudService::class.java)) }
        speakCurrent()
    }

    fun pause() {
        pendingPlay = false
        _state.update { it.copy(playing = false) }
        runCatching { tts?.stop() }
    }

    fun toggle() = if (_state.value.playing) pause() else play()

    fun next() = seekTo(_state.value.index + 1)
    fun previous() = seekTo(_state.value.index - 1)

    fun seekTo(index: Int) {
        val s = _state.value
        if (index !in s.utterances.indices) return
        _state.update { it.copy(index = index) }
        if (s.playing) speakCurrent()
    }

    fun setRate(context: Context, rate: Float) {
        _state.update { it.copy(rate = rate) }
        ReaderPrefs.save(context, ReaderPrefs.load(context).copy(rate = rate))
        tts?.setSpeechRate(rate)
        if (_state.value.playing) speakCurrent()
    }

    fun setVoice(context: Context, name: String?) {
        _state.update { it.copy(voiceName = name) }
        ReaderPrefs.save(context, ReaderPrefs.load(context).copy(voice = name))
        applyVoice()
        if (_state.value.playing) speakCurrent()
    }

    /** Stops speaking and drops the text; the service and notification go away. */
    fun stop() {
        pendingPlay = false
        runCatching { tts?.stop() }
        _state.update { it.copy(playing = false, utterances = emptyList(), index = 0, title = "") }
    }

    private fun speakCurrent() {
        val engine = tts ?: return
        val s = _state.value
        val u = s.current ?: return
        engine.speak(u.text, TextToSpeech.QUEUE_FLUSH, Bundle(), "$ID_PREFIX${s.index}")
    }

    private fun advance(utteranceId: String?) {
        val s = _state.value
        if (!s.playing || utteranceId != "$ID_PREFIX${s.index}") return
        if (s.index + 1 < s.utterances.size) {
            _state.update { it.copy(index = s.index + 1) }
            speakCurrent()
        } else _state.update { it.copy(playing = false) }
    }

    private const val ID_PREFIX = "ilyp-"
    private val PREFERRED = setOf("pt", "es", "en")
}
