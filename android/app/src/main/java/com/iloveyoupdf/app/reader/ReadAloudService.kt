package com.iloveyoupdf.app.reader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import com.chethan616.clearpdf.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Foreground service (type mediaPlayback) that keeps [ReadAloudPlayer] speaking with the screen
 * off, with a MediaSession so the notification, lock screen and headset buttons control it.
 * It stops itself when the player is stopped and when the app's task is swiped away.
 */
class ReadAloudService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var session: MediaSession? = null
    private var started = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val s = MediaSession(this, "iloveyoupdf-read-aloud").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() = ReadAloudPlayer.play()
                override fun onPause() = ReadAloudPlayer.pause()
                override fun onSkipToNext() = ReadAloudPlayer.next()
                override fun onSkipToPrevious() = ReadAloudPlayer.previous()
                override fun onStop() = ReadAloudPlayer.stop()
            })
            isActive = true
        }
        session = s
        scope.launch {
            ReadAloudPlayer.state.collect { st ->
                if (!st.active) { stopNow(); return@collect }
                update(st)
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_TOGGLE -> ReadAloudPlayer.toggle()
            ACTION_NEXT -> ReadAloudPlayer.next()
            ACTION_PREV -> ReadAloudPlayer.previous()
            ACTION_STOP -> ReadAloudPlayer.stop()
        }
        // startForegroundService() demands startForeground() promptly, even if we are stopping.
        update(ReadAloudPlayer.state.value)
        if (!ReadAloudPlayer.state.value.active) stopNow()
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        ReadAloudPlayer.stop()
        stopNow()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        scope.cancel()
        session?.release()
        session = null
        super.onDestroy()
    }

    private fun stopNow() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun update(st: ReadAloudState) {
        val s = session ?: return
        val actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_STOP
        s.setPlaybackState(
            PlaybackState.Builder()
                .setActions(actions)
                .setState(if (st.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, st.index.toLong(), st.rate)
                .build()
        )
        val title = st.title.ifBlank { getString(R.string.reader_read_aloud) }
        val subtitle = st.current?.let { getString(R.string.reader_page_n, it.page + 1) }.orEmpty()
        s.setMetadata(
            MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle)
                .build()
        )
        val notification = buildNotification(st, title, st.current?.text ?: subtitle, s)
        if (!started || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this, NOTIFICATION_ID, notification,
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
            )
            started = true
        } else {
            getSystemService(NotificationManager::class.java)?.notify(NOTIFICATION_ID, notification)
        }
    }

    private fun action(action: String, code: Int): PendingIntent = PendingIntent.getService(
        this, code, Intent(this, ReadAloudService::class.java).setAction(action),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    @Suppress("DEPRECATION")
    private fun buildNotification(st: ReadAloudState, title: String, text: String, s: MediaSession): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            if (nm?.getNotificationChannel(CHANNEL) == null) {
                nm?.createNotificationChannel(
                    NotificationChannel(CHANNEL, getString(R.string.reader_read_aloud), NotificationManager.IMPORTANCE_LOW)
                )
            }
            Notification.Builder(this, CHANNEL)
        } else Notification.Builder(this)
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 10, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        return builder
            .setSmallIcon(android.R.drawable.ic_lock_silent_mode_off)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setDeleteIntent(action(ACTION_STOP, 4))
            .setOngoing(st.playing)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(Notification.Action.Builder(android.R.drawable.ic_media_previous, getString(R.string.reader_previous), action(ACTION_PREV, 1)).build())
            .addAction(
                Notification.Action.Builder(
                    if (st.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
                    getString(if (st.playing) R.string.reader_pause else R.string.reader_play),
                    action(ACTION_TOGGLE, 2)
                ).build()
            )
            .addAction(Notification.Action.Builder(android.R.drawable.ic_media_next, getString(R.string.reader_next), action(ACTION_NEXT, 3)).build())
            .addAction(Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, getString(R.string.reader_stop), action(ACTION_STOP, 4)).build())
            .setStyle(Notification.MediaStyle().setMediaSession(s.sessionToken).setShowActionsInCompactView(0, 1, 2))
            .build()
    }

    companion object {
        private const val CHANNEL = "read_aloud"
        private const val NOTIFICATION_ID = 4711
        private const val ACTION_TOGGLE = "com.iloveyoupdf.app.reader.TOGGLE"
        private const val ACTION_NEXT = "com.iloveyoupdf.app.reader.NEXT"
        private const val ACTION_PREV = "com.iloveyoupdf.app.reader.PREV"
        private const val ACTION_STOP = "com.iloveyoupdf.app.reader.STOP"
    }
}
