package com.iloveyoupdf.app.ui.motion

import org.junit.Assert.assertEquals
import org.junit.Test

class MotionTest {
    @Test fun centerPressDoesNotTilt() = assertEquals(0f to 0f, tiltFor(0.5f, 0.5f))

    @Test fun cornersTiltTowardTheFingerUpToTheLimit() {
        assertEquals(TILT_DEGREES to -TILT_DEGREES, tiltFor(0f, 0f))   // top-left: lean back and left
        assertEquals(-TILT_DEGREES to TILT_DEGREES, tiltFor(1f, 1f))   // bottom-right
        assertEquals(-TILT_DEGREES to TILT_DEGREES, tiltFor(3f, 9f))   // clamped outside the card
    }
}
