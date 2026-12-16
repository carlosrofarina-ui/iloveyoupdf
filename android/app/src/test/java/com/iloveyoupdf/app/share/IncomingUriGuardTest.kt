package com.iloveyoupdf.app.share

import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class IncomingUriGuardTest {
    private val pkg = "com.iloveyoupdf.app"
    private val dirs = listOf("/data/user/0/$pkg", "/data/user/0/$pkg/files", "/data/user/0/$pkg/cache")

    private fun ok(u: String) = IncomingUriGuard.isAllowed(Uri.parse(u), pkg, dirs)

    @Test fun otherAppsContentUrisAreAccepted() {
        assertTrue(ok("content://com.android.providers.downloads.documents/document/42"))
        assertTrue(ok("content://com.whatsapp.provider.media/item/1"))
    }

    @Test fun ourOwnProvidersAreRefused() {
        assertFalse(ok("content://$pkg.provider/scan_images/vault-open/secret.pdf"))
        assertFalse(ok("content://$pkg/anything"))
        assertFalse(ok("content://COM.ILOVEYOUPDF.APP.provider/x"))
    }

    @Test fun publicFilesAreAccepted() {
        assertTrue(ok("file:///storage/emulated/0/Download/a.pdf"))
    }

    @Test fun privateFilesAreRefused() {
        assertFalse(ok("file:///data/user/0/$pkg/cache/vault-open/a.pdf"))
        assertFalse(ok("file:///data/data/$pkg/files/signature_vault/s1"))
        assertFalse(ok("file:///data/user/0/$pkg/databases/ilyp_vault.db"))
        assertFalse(ok("file:///storage/emulated/0/Download/../../../../data/user/0/$pkg/files/x.pdf"))
        assertFalse(ok("file:///proc/self/root/data/data/$pkg/files/x.pdf"))
    }

    @Test fun otherSchemesAndBlankPathsAreRefused() {
        assertFalse(ok("http://example.com/a.pdf"))
        assertFalse(ok("javascript:alert(1)"))
        assertFalse(ok("file://"))
    }

    @Test fun realContextRefusesItsOwnCache() {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val secret = File(ctx.cacheDir, "vault-open/a.pdf")
        assertFalse(IncomingUriGuard.isAllowed(ctx, Uri.fromFile(secret)))
        assertFalse(IncomingUriGuard.isAllowed(ctx, Uri.parse("content://${ctx.packageName}.provider/x/a.pdf")))
        assertTrue(IncomingUriGuard.isAllowed(ctx, Uri.parse("content://com.android.externalstorage.documents/document/a")))
    }

    @Test fun safeUrisOfDropsPrivateOnes() {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val good = Uri.parse("content://com.android.externalstorage.documents/document/a")
        val bad = Uri.fromFile(File(ctx.filesDir, "signature_vault/s1"))
        val intent = Intent(Intent.ACTION_SEND_MULTIPLE).setType("application/pdf")
            .putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(good, bad))
        assertEquals(listOf(good), ShareRouting.safeUrisOf(ctx, intent))
    }

    @Test fun backupRulesKeepPrivateDataOnDevice() {
        for (name in listOf("backup_rules.xml", "data_extraction_rules.xml")) {
            val f = listOf("src/main/res/xml/$name", "app/src/main/res/xml/$name").map(::File).first { it.isFile }
            val xml = f.readText()
            for (path in listOf("vault/", "ilyp_vault.db", "signature_vault/", "crash/", "ilyp_history.db")) {
                assertTrue("$name must exclude $path", xml.contains("path=\"$path\""))
            }
        }
    }
}
