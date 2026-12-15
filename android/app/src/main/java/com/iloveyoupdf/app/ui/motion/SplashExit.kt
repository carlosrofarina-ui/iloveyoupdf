package com.iloveyoupdf.app.ui.motion

import android.view.View
import android.view.animation.AccelerateInterpolator

/**
 * The splash exit: the brand symbol grows a little and fades as the app appears.
 *
 * Crash fix (v0.7.1): `SplashScreenViewProvider.iconView` is `platformView.iconView!!` on Android
 * 12+ (core-splashscreen 1.0.1). When the window was NOT started from the launcher — our document
 * window opened for "Abrir com" from WhatsApp, or restored from Recents — the system draws an
 * icon-less splash, `iconView` is null and the `!!` threw a NullPointerException on the main thread:
 * dark screen, then "o app apresenta falhas contínuas". The icon is optional here, and the splash is
 * always removed, whatever fails.
 */
object SplashExit {
    fun run(icon: () -> View?, view: View?, reduceMotion: Boolean, remove: () -> Unit) {
        try {
            val iconView = try { icon() } catch (_: Throwable) { null }
            if (reduceMotion || view == null) {
                remove()
                return
            }
            iconView?.animate()?.scaleX(1.25f)?.scaleY(1.25f)?.alpha(0f)?.setDuration(320L)
                ?.setInterpolator(AccelerateInterpolator())?.start()
            view.animate().alpha(0f).setStartDelay(120L).setDuration(260L)
                .withEndAction { runCatching(remove) }.start()
        } catch (_: Throwable) {
            runCatching(remove)
        }
    }
}
