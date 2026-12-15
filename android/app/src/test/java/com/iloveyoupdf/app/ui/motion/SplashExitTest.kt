package com.iloveyoupdf.app.ui.motion

import android.content.Context
import android.view.View
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The v0.7.0 crash: a window not started from the launcher (WhatsApp "Abrir com" → document
 * window, or Recents) gets an icon-less splash and core-splashscreen's `iconView` is
 * `platformView.iconView!!` → NullPointerException in the exit listener. The old listener read
 * `splash.iconView` unguarded; [iconlessSplash] reproduces exactly that getter.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SplashExitTest {
    private val ctx = ApplicationProvider.getApplicationContext<Context>()
    private val iconlessSplash: () -> View = { null!! }

    @Test fun theOldListenerCrashedOnAnIconlessSplash() {
        // What MainActivity did up to v0.7.0: `val icon = splash.iconView` first thing.
        val thrown = runCatching { iconlessSplash() }.exceptionOrNull()
        assertTrue(thrown is NullPointerException)
    }

    @Test fun iconlessSplashIsRemovedWithoutCrashing() {
        var removed = 0
        SplashExit.run(icon = iconlessSplash, view = null, reduceMotion = false) { removed++ }
        assertEquals(1, removed)
    }

    @Test fun iconlessSplashWithAViewStillAnimatesOut() {
        var removed = 0
        SplashExit.run(icon = iconlessSplash, view = View(ctx), reduceMotion = false) { removed++ }
        org.robolectric.shadows.ShadowLooper.idleMainLooper(1, java.util.concurrent.TimeUnit.SECONDS)
        assertEquals(1, removed)
    }

    @Test fun reducedMotionRemovesAtOnce() {
        var removed = 0
        SplashExit.run(icon = { View(ctx) }, view = View(ctx), reduceMotion = true) { removed++ }
        assertEquals(1, removed)
    }

    @Test fun aFailingRemoveNeverEscapes() {
        SplashExit.run(icon = iconlessSplash, view = null, reduceMotion = true) { error("boom") }
    }
}
