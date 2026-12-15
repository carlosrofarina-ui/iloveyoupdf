package com.iloveyoupdf.app.vault

import android.content.Context
import android.util.Base64
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * The vault's own PIN (4–12 digits), stored only as a salted PBKDF2 hash, plus the in-memory
 * "open" state. Five wrong PINs in a row lock entry for 30 s (doubling each time). Biometrics
 * (see [VaultBiometrics]) unlock the same session; nothing about the PIN leaves the device, so a
 * forgotten PIN with no biometrics means the vault can only be erased.
 */
class VaultLock(context: Context, private val clock: () -> Long = System::currentTimeMillis) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    val isSetUp: Boolean get() = prefs.contains(KEY_HASH)
    var biometricsEnabled: Boolean
        get() = prefs.getBoolean(KEY_BIO, false)
        set(v) { prefs.edit().putBoolean(KEY_BIO, v).apply() }

    fun setPin(pin: String) {
        require(isValidPin(pin)) { "PIN must be 4-12 digits" }
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
        prefs.edit()
            .putString(KEY_SALT, b64(salt))
            .putString(KEY_HASH, b64(hash(pin, salt, ITERATIONS)))
            .putInt(KEY_FAILS, 0).putLong(KEY_UNTIL, 0)
            .apply()
    }

    /** Milliseconds until another try is allowed (0 = now). */
    fun waitMillis(): Long = (prefs.getLong(KEY_UNTIL, 0) - clock()).coerceAtLeast(0)

    sealed interface Result {
        data object Ok : Result
        data class Wrong(val triesLeft: Int) : Result
        data class Locked(val millis: Long) : Result
    }

    fun check(pin: String): Result {
        waitMillis().takeIf { it > 0 }?.let { return Result.Locked(it) }
        val salt = prefs.getString(KEY_SALT, null)?.let(::unb64) ?: return Result.Wrong(0)
        val stored = prefs.getString(KEY_HASH, null)?.let(::unb64) ?: return Result.Wrong(0)
        if (MessageDigest.isEqual(stored, hash(pin, salt, ITERATIONS))) {
            prefs.edit().putInt(KEY_FAILS, 0).putInt(KEY_ROUNDS, 0).putLong(KEY_UNTIL, 0).apply()
            VaultSession.unlock()
            return Result.Ok
        }
        val fails = prefs.getInt(KEY_FAILS, 0) + 1
        if (fails >= MAX_FAILS) {
            val rounds = prefs.getInt(KEY_ROUNDS, 0)
            val wait = lockoutMillis(rounds)
            prefs.edit().putInt(KEY_FAILS, 0).putInt(KEY_ROUNDS, rounds + 1).putLong(KEY_UNTIL, clock() + wait).apply()
            return Result.Locked(wait)
        }
        prefs.edit().putInt(KEY_FAILS, fails).apply()
        return Result.Wrong(MAX_FAILS - fails)
    }

    /** Forgets the PIN and biometrics setting (used when the vault is erased). */
    fun reset() = prefs.edit().clear().apply()

    companion object {
        private const val PREFS = "ilyp_vault_lock"
        private const val KEY_SALT = "salt"
        private const val KEY_HASH = "hash"
        private const val KEY_FAILS = "fails"
        private const val KEY_ROUNDS = "rounds"
        private const val KEY_UNTIL = "until"
        private const val KEY_BIO = "bio"
        const val MAX_FAILS = 5
        private const val ITERATIONS = 120_000

        fun isValidPin(pin: String) = pin.length in 4..12 && pin.all { it in '0'..'9' }

        /** 30 s, 60 s, 120 s … capped at 1 h. */
        fun lockoutMillis(round: Int): Long = (30_000L shl round.coerceIn(0, 7)).coerceAtMost(3_600_000L)

        fun hash(pin: String, salt: ByteArray, iterations: Int): ByteArray {
            val spec = PBEKeySpec(pin.toCharArray(), salt, iterations, 256)
            return try { SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded } finally { spec.clearPassword() }
        }

        private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)
        private fun unb64(s: String) = Base64.decode(s, Base64.NO_WRAP)
    }
}

/** Is the vault open right now? Process memory only: a restart always starts locked. */
object VaultSession {
    private val _unlocked = MutableStateFlow(false)
    val unlocked: StateFlow<Boolean> = _unlocked

    fun unlock() { _unlocked.value = true }

    /**
     * True while the vault itself has a system file picker open (add / export): the app is
     * stopped then, but the user hasn't left, so the auto-lock waits for the picker to return.
     */
    @Volatile var pickerOpen: Boolean = false

    /** Locks and wipes every decrypted copy made while it was open. */
    fun lock(context: Context) {
        _unlocked.value = false
        pickerOpen = false
        VaultRules.openDir(context).deleteRecursively()
    }
}
