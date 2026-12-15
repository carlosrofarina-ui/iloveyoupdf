package com.iloveyoupdf.app.forms

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.text.PDFTextStripper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PdfFormsTest {
    @Before fun init() = PDFBoxResourceLoader.init(ApplicationProvider.getApplicationContext<Context>())

    private fun blank(rotation: Int = 0): File = File.createTempFile("blank", ".pdf").also { f ->
        PDDocument().use { d -> d.addPage(PDPage(PDRectangle.A4).apply { this.rotation = rotation }); d.save(f) }
    }

    private fun field(id: Long, kind: FormKind, name: String, y: Float, w: Float = 0.3f, h: Float = 0.03f, value: String = "",
                      required: Boolean = false, options: List<String> = emptyList(), option: String = "", x: Float = 0.1f) =
        NewField(id, 0, kind, Box(x, y, w, h), name, required, value, options, option)

    private fun created(rotation: Int = 0, fields: List<NewField>): File {
        val out = File.createTempFile("form", ".pdf")
        out.outputStream().use { PdfForms.create(blank(rotation), fields, it) }
        return out
    }

    private val all = listOf(
        field(1, FormKind.TEXT, "nome", 0.1f, value = "Ana", required = true),
        field(2, FormKind.CHECKBOX, "aceito", 0.2f, 0.03f, 0.02f, value = "true"),
        field(3, FormKind.RADIO, "plano", 0.3f, 0.03f, 0.02f, option = "basico"),
        field(4, FormKind.RADIO, "plano", 0.3f, 0.03f, 0.02f, option = "pro", value = "pro", x = 0.3f),
        field(5, FormKind.DROPDOWN, "estado", 0.4f, options = listOf("SP", "RJ"), value = "RJ"),
        field(6, FormKind.DATE, "nascimento", 0.5f),
        field(7, FormKind.SIGNATURE, "assinatura", 0.6f, h = 0.06f),
    )

    @Test fun createsAValidFormWithEveryKind() {
        val f = PdfForms.read(created(fields = all))
        assertEquals(listOf("nome", "aceito", "plano", "estado", "nascimento", "assinatura"), f.map { it.name })
        assertEquals(listOf(FormKind.TEXT, FormKind.CHECKBOX, FormKind.RADIO, FormKind.DROPDOWN, FormKind.DATE, FormKind.SIGNATURE), f.map { it.kind })
        val v = f.associate { it.name to it.value }
        assertEquals("Ana", v["nome"]); assertEquals("true", v["aceito"]); assertEquals("pro", v["plano"]); assertEquals("RJ", v["estado"])
        assertTrue(f.first { it.name == "nome" }.required)
        assertEquals(listOf("basico", "pro"), f.first { it.name == "plano" }.options)
        val w = f.first().widgets.single()
        assertEquals(0.1f, w.box.x, 0.002f); assertEquals(0.1f, w.box.y, 0.002f); assertEquals(0.3f, w.box.w, 0.002f)
    }

    @Test fun boxesSurviveRotatedPages() {
        val w = PdfForms.read(created(90, listOf(field(1, FormKind.TEXT, "r", 0.5f, x = 0.25f)))).single().widgets.single()
        assertEquals(0.25f, w.box.x, 0.002f); assertEquals(0.5f, w.box.y, 0.002f)
    }

    @Test fun fillsAndKeepsTheValues() {
        val out = File.createTempFile("filled", ".pdf")
        out.outputStream().use {
            PdfForms.fill(created(fields = all), mapOf("nome" to "Maria", "aceito" to "", "plano" to "basico", "estado" to "SP", "nascimento" to "15/12/2026"), false, it)
        }
        val v = PdfForms.read(out).associate { it.name to it.value }
        assertEquals("Maria", v["nome"]); assertEquals("", v["aceito"]); assertEquals("basico", v["plano"]); assertEquals("SP", v["estado"]); assertEquals("15/12/2026", v["nascimento"])
    }

    @Test fun flattenRemovesTheFieldsAndKeepsTheText() {
        val out = File.createTempFile("flat", ".pdf")
        out.outputStream().use { PdfForms.fill(created(fields = all), mapOf("nome" to "Plana"), true, it) }
        assertEquals(emptyList<FormInfo>(), PdfForms.read(out))
        val text = PDDocument.load(out).use { PDFTextStripper().getText(it) }
        assertTrue(text, text.contains("Plana"))
    }

    @Test fun requiredAndNames() {
        val f = listOf(
            FormInfo("a", FormKind.TEXT, "", true, false), FormInfo("b", FormKind.CHECKBOX, "", true, false),
            FormInfo("c", FormKind.TEXT, "", false, false), FormInfo("s", FormKind.SIGNATURE, "", true, false),
        )
        assertEquals(listOf("a", "b"), PdfForms.missingRequired(f, emptyMap()))
        assertEquals(emptyList<String>(), PdfForms.missingRequired(f, mapOf("a" to "x", "b" to "true")))
        assertEquals("texto_3", PdfForms.uniqueName("texto", listOf("texto", "texto_2")))
        assertEquals("contrato-preenchido.pdf", PdfForms.filledName("contrato.pdf"))
    }
}
