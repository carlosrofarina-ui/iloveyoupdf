package com.iloveyoupdf.app.links

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Play Console limits for the fastlane listing (title 30, short 80, full 4000, changelog 500). */
class StoreListingTest {
    private val meta = listOf("../fastlane/metadata/android", "fastlane/metadata/android")
        .map(::File).first { it.isDirectory }

    private fun text(locale: String, name: String) = File(meta, "$locale/$name").readText().trimEnd()

    @Test
    fun everyLocaleFitsThePlayLimits() {
        val locales = meta.list()!!.sorted()
        assertEquals(listOf("en-US", "es-ES", "pt-BR"), locales)
        for (l in locales) {
            assertTrue("$l title", text(l, "title.txt").length in 1..30)
            assertTrue("$l short", text(l, "short_description.txt").length in 1..80)
            assertTrue("$l full", text(l, "full_description.txt").length in 1..4000)
            File(meta, "$l/changelogs").listFiles()!!.forEach { assertTrue("$l ${it.name}", it.readText().trimEnd().length in 1..500) }
            assertTrue("$l feature graphic", File(meta, "$l/images/featureGraphic.png").isFile)
            assertTrue("$l screenshots", File(meta, "$l/images/phoneScreenshots").list()!!.size in 2..8)
        }
    }
}
