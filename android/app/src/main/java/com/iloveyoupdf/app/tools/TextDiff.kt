package com.iloveyoupdf.app.tools

/** Line diff (LCS) for "Compare PDFs": the server extracts the text, the device compares it. */
object TextDiff {
    enum class Kind { SAME, ADDED, REMOVED }
    data class Line(val kind: Kind, val text: String)

    fun diff(a: String, b: String): List<Line> {
        val x = a.lines().map { it.trimEnd() }.filter { it.isNotBlank() }
        val y = b.lines().map { it.trimEnd() }.filter { it.isNotBlank() }
        // Cap the table so a huge document can't exhaust memory: past it, compare as sets.
        if (x.size.toLong() * y.size > 4_000_000L) {
            val ys = y.toHashSet(); val xs = x.toHashSet()
            return x.filter { it !in ys }.map { Line(Kind.REMOVED, it) } + y.filter { it !in xs }.map { Line(Kind.ADDED, it) }
        }
        val n = x.size; val m = y.size
        val dp = Array(n + 1) { IntArray(m + 1) }
        for (i in n - 1 downTo 0) for (j in m - 1 downTo 0) {
            dp[i][j] = if (x[i] == y[j]) dp[i + 1][j + 1] + 1 else maxOf(dp[i + 1][j], dp[i][j + 1])
        }
        val out = ArrayList<Line>()
        var i = 0; var j = 0
        while (i < n && j < m) {
            when {
                x[i] == y[j] -> { out += Line(Kind.SAME, x[i]); i++; j++ }
                dp[i + 1][j] >= dp[i][j + 1] -> { out += Line(Kind.REMOVED, x[i]); i++ }
                else -> { out += Line(Kind.ADDED, y[j]); j++ }
            }
        }
        while (i < n) out += Line(Kind.REMOVED, x[i++])
        while (j < m) out += Line(Kind.ADDED, y[j++])
        return out
    }
}
