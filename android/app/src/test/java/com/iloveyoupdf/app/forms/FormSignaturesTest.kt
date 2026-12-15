package com.iloveyoupdf.app.forms

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import androidx.test.core.app.ApplicationProvider
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.graphics.image.PDImageXObject
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class FormSignaturesTest {
    @Before fun init() = PDFBoxResourceLoader.init(ApplicationProvider.getApplicationContext<Context>())

    private fun blank(): File = File.createTempFile("blank", ".pdf").also { f ->
        PDDocument().use { d -> d.addPage(PDPage(PDRectangle.A4)); d.save(f) }
    }

    private val sig: Bitmap = Bitmap.createBitmap(40, 10, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.BLUE) }

    private fun images(f: File): Int = PDDocument.load(f).use { d ->
        val res = d.getPage(0).resources ?: return@use 0
        res.xObjectNames.count { res.getXObject(it) is PDImageXObject }
    }

    private val sigField = NewField(7, 0, FormKind.SIGNATURE, Box(0.1f, 0.8f, 0.3f, 0.06f), "assinatura")
    private val textField = NewField(8, 0, FormKind.TEXT, Box(0.1f, 0.1f, 0.3f, 0.03f), "nome")

    @Test fun fitKeepsAspectAndCentres() {
        val r = FormSignatures.fit(PDRectangle(100f, 200f, 180f, 50f), 40, 10)
        // 40×10 in 180×50 → scale 4.5 → 180×45, centred vertically
        assertEquals(100f, r[0], 0.01f); assertEquals(202.5f, r[1], 0.01f)
        assertEquals(180f, r[2], 0.01f); assertEquals(45f, r[3], 0.01f)
    }

    @Test fun createDrawsTheChosenSignatureInTheNewField() {
        val out = File.createTempFile("form", ".pdf")
        out.outputStream().use { FormSignatures.create(blank(), listOf(textField, sigField), mapOf(7L to sig), it) }
        assertEquals(1, images(out))
    }

    @Test fun createWithoutChoiceAddsNoImage() {
        val out = File.createTempFile("form", ".pdf")
        out.outputStream().use { FormSignatures.create(blank(), listOf(sigField), emptyMap(), it) }
        assertEquals(0, images(out))
    }

    @Test fun fillDrawsIntoAnExistingSignatureFieldAndSurvivesFlatten() {
        val form = File.createTempFile("form", ".pdf")
        form.outputStream().use { PdfForms.create(blank(), listOf(textField, sigField), it) }
        val out = File.createTempFile("filled", ".pdf")
        out.outputStream().use { FormSignatures.fill(form, mapOf("nome" to "Ana"), true, mapOf("assinatura" to sig), it) }
        assertEquals(1, images(out))
    }
}
