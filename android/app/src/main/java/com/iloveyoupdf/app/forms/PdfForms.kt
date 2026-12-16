package com.iloveyoupdf.app.forms

import com.tom_roush.pdfbox.cos.COSDictionary
import com.tom_roush.pdfbox.cos.COSName
import com.tom_roush.pdfbox.cos.COSStream
import com.tom_roush.pdfbox.cos.COSString
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.PDResources
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationWidget
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAppearanceDictionary
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAppearanceEntry
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAppearanceStream
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDAcroForm
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDCheckBox
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDComboBox
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDField
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDListBox
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDRadioButton
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDSignatureField
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDTerminalField
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDTextField
import java.io.File
import java.io.OutputStream

/**
 * "Formulários PDF" on the device (same tool as the site's /pdf-forms): read, fill, flatten and
 * create AcroForm fields with PdfBox. Boxes are page fractions of the page as displayed (after
 * /Rotate), origin top-left — the same convention as the site (web/src/lib/forms).
 */
enum class FormKind { TEXT, CHECKBOX, RADIO, DROPDOWN, LIST, DATE, SIGNATURE }

data class Box(val x: Float, val y: Float, val w: Float, val h: Float)

data class FormWidget(val page: Int, val box: Box, val option: String? = null)

data class FormInfo(
    val name: String,
    val kind: FormKind,
    /** text/date: text; checkbox: "true"/""; radio/dropdown: chosen option; list: options joined by "\n" */
    val value: String,
    val required: Boolean,
    val readOnly: Boolean,
    val options: List<String> = emptyList(),
    val widgets: List<FormWidget> = emptyList(),
)

/** A field drawn in the Create tab. Radio buttons with the same name form one group. */
data class NewField(
    val id: Long,
    val page: Int,
    val kind: FormKind,
    val box: Box,
    val name: String,
    val required: Boolean = false,
    val value: String = "",
    val options: List<String> = emptyList(),
    val option: String = "",
)

object PdfForms {
    const val DATE_FORMAT = "dd/mm/yyyy"

    // ---- pure helpers (unit-tested without a PDF) ----

    /** Names of required fields left empty (signature fields are signed with the Sign tool). */
    fun missingRequired(fields: List<FormInfo>, values: Map<String, String>): List<String> =
        fields.filter { it.required && it.kind != FormKind.SIGNATURE && (values[it.name] ?: it.value).isBlank() }.map { it.name }

    fun uniqueName(base: String, taken: Collection<String>): String {
        if (base !in taken) return base
        var i = 2
        while ("${base}_$i" in taken) i++
        return "${base}_$i"
    }

    fun isDateScript(js: String) = Regex("AFDate_(Format|Keystroke)").containsMatchIn(js)

    fun filledName(name: String) = "${name.substringBeforeLast('.').ifBlank { "documento" }}-preenchido.pdf"
    fun formName(name: String) = "${name.substringBeforeLast('.').ifBlank { "documento" }}-formulario.pdf"

    /** Displayed page box (fractions) → PDF rectangle, for a page with the given box and /Rotate. */
    fun toPdfRect(b: Box, page: PDRectangle, rotation: Int): PDRectangle {
        val rot = ((rotation % 360) + 360) % 360
        val vw = if (rot % 180 == 0) page.width else page.height
        val vh = if (rot % 180 == 0) page.height else page.width
        fun pdf(u: Float, v: Float): Pair<Float, Float> = when (rot) {
            90 -> page.lowerLeftX + v to page.lowerLeftY + u
            180 -> page.lowerLeftX + page.width - u to page.lowerLeftY + v
            270 -> page.lowerLeftX + page.width - v to page.lowerLeftY + page.height - u
            else -> page.lowerLeftX + u to page.lowerLeftY + page.height - v
        }
        val a = pdf(b.x * vw, b.y * vh)
        val c = pdf((b.x + b.w) * vw, (b.y + b.h) * vh)
        return PDRectangle(minOf(a.first, c.first), minOf(a.second, c.second), kotlin.math.abs(c.first - a.first), kotlin.math.abs(c.second - a.second))
    }

    /** Inverse of [toPdfRect]. */
    fun toBox(r: PDRectangle, page: PDRectangle, rotation: Int): Box {
        val rot = ((rotation % 360) + 360) % 360
        val vw = if (rot % 180 == 0) page.width else page.height
        val vh = if (rot % 180 == 0) page.height else page.width
        fun view(x: Float, y: Float): Pair<Float, Float> = when (rot) {
            90 -> y - page.lowerLeftY to x - page.lowerLeftX
            180 -> page.lowerLeftX + page.width - x to y - page.lowerLeftY
            270 -> page.lowerLeftY + page.height - y to page.lowerLeftX + page.width - x
            else -> x - page.lowerLeftX to page.lowerLeftY + page.height - y
        }
        val a = view(r.lowerLeftX, r.lowerLeftY)
        val c = view(r.upperRightX, r.upperRightY)
        return Box(minOf(a.first, c.first) / vw, minOf(a.second, c.second) / vh, kotlin.math.abs(c.first - a.first) / vw, kotlin.math.abs(c.second - a.second) / vh)
    }

    // ---- read ----

    fun read(file: File): List<FormInfo> = com.kyant.pdfcore.io.PdfLoad.load(file).use { read(it) }

    fun read(doc: PDDocument): List<FormInfo> {
        val form = doc.documentCatalog.acroForm ?: return emptyList()
        val pages = doc.pages.toList()
        return form.fieldTree.filterIsInstance<PDTerminalField>().mapNotNull { f ->
            val base = FormInfo(f.fullyQualifiedName, FormKind.TEXT, "", f.isRequired, f.isReadOnly)
            val info = when (f) {
                is PDTextField -> base.copy(kind = if (isDate(f)) FormKind.DATE else FormKind.TEXT, value = f.value ?: "")
                is PDCheckBox -> base.copy(kind = FormKind.CHECKBOX, value = if (f.isChecked) "true" else "")
                is PDRadioButton -> base.copy(kind = FormKind.RADIO, value = f.value.takeUnless { it == "Off" } ?: "", options = radioOptions(f))
                is PDComboBox -> base.copy(kind = FormKind.DROPDOWN, value = f.value.firstOrNull() ?: "", options = f.options)
                is PDListBox -> base.copy(kind = FormKind.LIST, value = f.value.joinToString("\n"), options = f.options)
                is PDSignatureField -> base.copy(kind = FormKind.SIGNATURE)
                else -> null
            } ?: return@mapNotNull null
            info.copy(widgets = f.widgets.mapNotNull { w -> widgetOf(doc, pages, w, f) })
        }
    }

    private fun radioOptions(f: PDRadioButton): List<String> =
        f.widgets.mapNotNull { onValue(it) }.distinct().ifEmpty { f.exportValues }

    private fun onValue(w: PDAnnotationWidget): String? = runCatching {
        w.appearance?.normalAppearance?.subDictionary?.keys?.map { it.name }?.firstOrNull { it != "Off" }
    }.getOrNull()

    private fun widgetOf(doc: PDDocument, pages: List<PDPage>, w: PDAnnotationWidget, f: PDField): FormWidget? {
        var index = w.page?.let { p -> pages.indexOfFirst { it.cosObject === p.cosObject } } ?: -1
        if (index < 0) index = pages.indexOfFirst { p -> p.annotations.any { it.cosObject === w.cosObject } }
        if (index < 0) return null
        val page = pages[index]
        val box = toBox(w.rectangle ?: return null, page.cropBox ?: page.mediaBox, page.rotation)
        return FormWidget(index, box, if (f is PDRadioButton) onValue(w) else null)
    }

    private fun isDate(f: PDTextField): Boolean {
        val aa = f.cosObject.getDictionaryObject(COSName.AA) as? COSDictionary ?: return false
        return listOf("F", "K").any { k ->
            val action = aa.getDictionaryObject(COSName.getPDFName(k)) as? COSDictionary ?: return@any false
            val js = when (val o = action.getDictionaryObject(COSName.JS)) {
                is COSString -> o.string
                is COSStream -> o.createInputStream().use { it.readBytes().toString(Charsets.ISO_8859_1) }
                else -> ""
            }
            isDateScript(js)
        }
    }

    // ---- fill ----

    /** Fills [values] into the form; with [flatten], burns them into the pages and drops the fields. */
    fun fill(src: File, values: Map<String, String>, flatten: Boolean, out: OutputStream) {
        com.kyant.pdfcore.io.PdfLoad.load(src).use { doc ->
            fill(doc, values, flatten)
            doc.save(out)
        }
    }

    fun fill(doc: PDDocument, values: Map<String, String>, flatten: Boolean) {
        val form = doc.documentCatalog.acroForm ?: return
        ensureResources(form)
        for ((name, v) in values) {
            val f = form.getField(name) as? PDTerminalField ?: continue
            if (f.isReadOnly) continue
            when (f) {
                is PDTextField -> f.value = v
                is PDCheckBox -> if (v == "true") f.check() else f.unCheck()
                is PDRadioButton -> f.value = v.ifBlank { "Off" }
                is PDComboBox -> runCatching { if (v.isBlank()) f.setValue(emptyList<String>()) else f.setValue(v) }
                is PDListBox -> runCatching { f.setValue(v.split("\n").filter { it.isNotBlank() }) }
                else -> {}
            }
        }
        if (flatten) {
            // empty signature fields have nothing to keep
            val sigs = form.fields.filterIsInstance<PDSignatureField>().filter { it.value == null }
            if (sigs.isNotEmpty()) removeFields(doc, form, sigs)
            form.flatten()
        }
    }

    private fun removeFields(doc: PDDocument, form: PDAcroForm, fields: List<PDTerminalField>) {
        for (f in fields) {
            for (w in f.widgets) for (p in doc.pages) p.annotations = p.annotations.filterNot { it.cosObject === w.cosObject }
            form.fields = form.fields.filterNot { it.cosObject === f.cosObject }
        }
    }

    // ---- create ----

    fun create(src: File, fields: List<NewField>, out: OutputStream) {
        com.kyant.pdfcore.io.PdfLoad.load(src).use { doc ->
            create(doc, fields)
            doc.save(out)
        }
    }

    private fun ensureResources(form: PDAcroForm) {
        val res = form.defaultResources ?: PDResources().also { form.defaultResources = it }
        if (res.getFont(COSName.getPDFName("Helv")) == null) res.put(COSName.getPDFName("Helv"), PDType1Font.HELVETICA)
        if (form.defaultAppearance.isNullOrBlank()) form.defaultAppearance = "/Helv 0 Tf 0 g"
    }

    fun create(doc: PDDocument, fields: List<NewField>) {
        val catalog = doc.documentCatalog
        val form = catalog.acroForm ?: PDAcroForm(doc).also { catalog.acroForm = it }
        ensureResources(form)
        val taken = form.fieldTree.map { it.fullyQualifiedName }.toMutableSet()
        val radios = mutableMapOf<String, PDRadioButton>()
        val radioDefaults = mutableMapOf<String, String>()
        val added = mutableListOf<PDField>()
        for (nf in fields) {
            if (nf.page !in 0 until doc.numberOfPages) continue
            val page = doc.getPage(nf.page)
            val rect = toPdfRect(nf.box, page.cropBox ?: page.mediaBox, page.rotation)
            val existingRadio = if (nf.kind == FormKind.RADIO) radios[nf.name] else null
            val name = existingRadio?.partialName ?: uniqueName(nf.name.trim().ifBlank { nf.kind.name.lowercase() }, taken).also { taken += it }
            fun widget(w: PDAnnotationWidget) {
                w.rectangle = rect; w.page = page; w.isPrinted = true
                page.annotations.add(w)
            }
            when (nf.kind) {
                FormKind.TEXT, FormKind.DATE -> {
                    val t = PDTextField(form)
                    t.partialName = name
                    t.defaultAppearance = "/Helv 0 Tf 0 g"
                    if (nf.kind == FormKind.DATE) {
                        val aa = COSDictionary()
                        aa.setItem(COSName.getPDFName("K"), js("AFDate_KeystrokeEx(\"$DATE_FORMAT\");"))
                        aa.setItem(COSName.getPDFName("F"), js("AFDate_FormatEx(\"$DATE_FORMAT\");"))
                        t.cosObject.setItem(COSName.AA, aa)
                        t.maxLen = DATE_FORMAT.length
                    }
                    widget(t.widgets[0])
                    form.fields.add(t); added += t
                    if (nf.required) t.isRequired = true
                    if (nf.value.isNotBlank()) t.value = nf.value
                }
                FormKind.CHECKBOX -> {
                    val c = PDCheckBox(form)
                    c.partialName = name
                    val w = c.widgets[0]
                    widget(w)
                    w.appearance = onOffAppearance(doc, rect, "Yes", round = false)
                    form.fields.add(c); added += c
                    if (nf.required) c.isRequired = true
                    if (nf.value == "true") c.check() else c.unCheck()
                }
                FormKind.RADIO -> {
                    val r = existingRadio ?: PDRadioButton(form).also {
                        it.partialName = name
                        it.widgets = emptyList()
                        radios[name] = it
                        form.fields.add(it); added += it
                    }
                    val option = nf.option.ifBlank { (r.widgets.size + 1).toString() }
                    val w = PDAnnotationWidget()
                    w.cosObject.setItem(COSName.PARENT, r.cosObject)
                    widget(w)
                    w.appearance = onOffAppearance(doc, rect, option, round = true)
                    w.cosObject.setName(COSName.AS, "Off")
                    r.widgets = r.widgets + w
                    if (nf.required) r.isRequired = true
                    if (nf.value.isNotBlank()) radioDefaults[name] = nf.value
                }
                FormKind.DROPDOWN, FormKind.LIST -> {
                    val d = PDComboBox(form)
                    d.partialName = name
                    d.defaultAppearance = "/Helv 0 Tf 0 g"
                    val opts = nf.options.map { it.trim() }.filter { it.isNotEmpty() }
                    d.options = opts
                    widget(d.widgets[0])
                    form.fields.add(d); added += d
                    if (nf.required) d.isRequired = true
                    if (nf.value in opts) d.setValue(nf.value)
                }
                FormKind.SIGNATURE -> {
                    val s = PDSignatureField(form)
                    s.partialName = name
                    widget(s.widgets[0])
                    form.fields.add(s); added += s
                    if (nf.required) s.isRequired = true
                }
            }
        }
        for ((name, v) in radioDefaults) radios[name]?.let { r -> if (v in radioOptions(r)) r.value = v }
        form.setNeedAppearances(false)
        form.refreshAppearances(added.filterIsInstance<PDTextField>() + added.filterIsInstance<PDComboBox>())
    }

    private fun js(code: String) = COSDictionary().apply {
        setName(COSName.S, "JavaScript")
        setItem(COSName.JS, COSString(code))
    }

    /** /N appearances "on" (a check mark or dot) and /Off, both with a thin brand-navy border. */
    private fun onOffAppearance(doc: PDDocument, rect: PDRectangle, on: String, round: Boolean): PDAppearanceDictionary {
        fun stream(checked: Boolean): PDAppearanceStream {
            val s = PDAppearanceStream(doc)
            s.bBox = PDRectangle(rect.width, rect.height)
            s.resources = PDResources()
            PDPageContentStream(doc, s).use { cs ->
                val w = rect.width; val h = rect.height
                cs.setStrokingColor(0.106f, 0.145f, 0.224f)
                cs.setLineWidth(1f)
                if (round) {
                    circle(cs, w / 2, h / 2, minOf(w, h) / 2 - 0.5f); cs.stroke()
                    if (checked) { cs.setNonStrokingColor(0.106f, 0.145f, 0.224f); circle(cs, w / 2, h / 2, minOf(w, h) / 4); cs.fill() }
                } else {
                    cs.addRect(0.5f, 0.5f, w - 1f, h - 1f); cs.stroke()
                    if (checked) {
                        cs.setLineWidth(maxOf(1f, minOf(w, h) / 8))
                        cs.moveTo(w * 0.2f, h * 0.5f); cs.lineTo(w * 0.42f, h * 0.25f); cs.lineTo(w * 0.8f, h * 0.78f); cs.stroke()
                    }
                }
            }
            return s
        }
        val n = COSDictionary()
        n.setItem(COSName.getPDFName(on), stream(true).cosObject)
        n.setItem(COSName.getPDFName("Off"), stream(false).cosObject)
        return PDAppearanceDictionary().apply { normalAppearance = PDAppearanceEntry(n) }
    }

    private fun circle(cs: PDPageContentStream, cx: Float, cy: Float, r: Float) {
        val k = 0.5523f * r
        cs.moveTo(cx + r, cy)
        cs.curveTo(cx + r, cy + k, cx + k, cy + r, cx, cy + r)
        cs.curveTo(cx - k, cy + r, cx - r, cy + k, cx - r, cy)
        cs.curveTo(cx - r, cy - k, cx - k, cy - r, cx, cy - r)
        cs.curveTo(cx + k, cy - r, cx + r, cy - k, cx + r, cy)
        cs.closePath()
    }
}
