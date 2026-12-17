package com.iloveyoupdf.app.scan

/** Why an image could not be read or a PDF could not be made: picks the message the user sees. */
class ScanFailure(val kind: Kind, detail: String, cause: Throwable? = null) : Exception("${kind.name}: $detail", cause) {
    enum class Kind {
        /** The file could not be opened (permission revoked, deleted, provider gone). */
        READ,
        /** Opened, but not an image this device decodes. */
        FORMAT,
        /** Out of memory even at reduced size. */
        MEMORY,
        /** The PDF could not be written (storage full, folder missing). */
        STORAGE,
        OTHER,
    }

    companion object {
        /** Pure: the kind behind any error from the decode / export path. */
        fun kindOf(error: Throwable): Kind {
            var e: Throwable? = error
            while (e != null) {
                when (e) {
                    is ScanFailure -> return e.kind
                    is OutOfMemoryError -> return Kind.MEMORY
                    is java.io.FileNotFoundException, is SecurityException -> return Kind.READ
                    is java.io.IOException -> if (e.message.orEmpty().contains("ENOSPC") || e.message.orEmpty().contains("No space")) return Kind.STORAGE
                }
                e = e.cause
            }
            return if (error is java.io.IOException) Kind.STORAGE else Kind.OTHER
        }
    }
}
