package com.iloveyoupdf.app.vault

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class VaultLockTest {
    private val context get() = ApplicationProvider.getApplicationContext<Context>()
    private var now = 1_000_000L
    private lateinit var lock: VaultLock

    @Before fun setUp() { lock = VaultLock(context) { now }; lock.reset(); VaultSession.lock(context) }
    @After fun tearDown() { lock.reset(); VaultSession.lock(context) }

    @Test fun pinRules() {
        assertTrue(VaultLock.isValidPin("1234"))
        assertTrue(VaultLock.isValidPin("123456789012"))
        assertFalse(VaultLock.isValidPin("123"))
        assertFalse(VaultLock.isValidPin("1234567890123"))
        assertFalse(VaultLock.isValidPin("12a4"))
        assertEquals(30_000L, VaultLock.lockoutMillis(0))
        assertEquals(60_000L, VaultLock.lockoutMillis(1))
        assertEquals(3_600_000L, VaultLock.lockoutMillis(20))
    }

    @Test fun pinIsStoredHashedAndUnlocks() {
        assertFalse(lock.isSetUp)
        lock.setPin("2580")
        assertTrue(lock.isSetUp)
        val prefs = context.getSharedPreferences("ilyp_vault_lock", Context.MODE_PRIVATE).all.values.joinToString()
        assertFalse(prefs.contains("2580"))
        assertFalse(VaultSession.unlocked.value)
        assertEquals(VaultLock.Result.Ok, lock.check("2580"))
        assertTrue(VaultSession.unlocked.value)
    }

    @Test fun wrongPinsLockOutThenRecover() {
        lock.setPin("2580")
        repeat(VaultLock.MAX_FAILS - 1) { i -> assertEquals(VaultLock.Result.Wrong(VaultLock.MAX_FAILS - 1 - i), lock.check("0000")) }
        assertEquals(VaultLock.Result.Locked(30_000L), lock.check("0000"))
        // even the right PIN waits during the lockout
        assertTrue(lock.check("2580") is VaultLock.Result.Locked)
        assertFalse(VaultSession.unlocked.value)
        now += 30_001
        assertEquals(VaultLock.Result.Ok, lock.check("2580"))
    }

    @Test fun lockoutDoubles() {
        lock.setPin("2580")
        repeat(VaultLock.MAX_FAILS) { lock.check("0000") }
        now += 30_001
        repeat(VaultLock.MAX_FAILS - 1) { lock.check("0000") }
        assertEquals(VaultLock.Result.Locked(60_000L), lock.check("0000"))
    }
}
