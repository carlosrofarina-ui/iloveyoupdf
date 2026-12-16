package com.iloveyoupdf.app.invoice

import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Cells are text or numbers (Double). */
data class Sheet(val header: List<String>, val rows: List<List<Any>>)

/** CSV (";" and decimal comma, as Brazilian spreadsheets expect) and a real XLSX, no libraries. */
object InvoiceExport {
    private fun num(d: Double) = if (d == Math.floor(d) && !d.isInfinite()) d.toLong().toString() else d.toBigDecimal().stripTrailingZeros().toPlainString()

    private fun csvCell(v: Any, sep: Char): String {
        val s = if (v is Double) num(v).replace('.', ',') else v.toString()
        return if (s.any { it == '"' || it == '\n' || it == '\r' || it == sep } || s.firstOrNull() in setOf('=', '+', '-', '@')) "\"" + s.replace("\"", "\"\"") + "\"" else s
    }

    /** With BOM so Excel reads UTF-8; values starting with = + - @ are quoted (never formulas). */
    fun csv(sheet: Sheet, sep: Char = ';'): String =
        "\uFEFF" + (listOf(sheet.header) + sheet.rows).joinToString("\r\n") { r -> r.joinToString(sep.toString()) { csvCell(it, sep) } } + "\r\n"

    private fun xml(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
        .filter { it == '\t' || it == '\n' || it == '\r' || it >= ' ' }

    fun colName(i: Int): String {
        var n = i + 1; val sb = StringBuilder()
        while (n > 0) { sb.insert(0, ('A' + (n - 1) % 26)); n = (n - 1) / 26 }
        return sb.toString()
    }

    private fun sheetXml(sheet: Sheet): String {
        fun row(cells: List<Any>, r: Int, header: Boolean) = buildString {
            append("<row r=\"$r\">")
            cells.forEachIndexed { c, v ->
                val ref = colName(c) + r
                when {
                    v is Double -> append("<c r=\"$ref\" s=\"2\"><v>${num(v)}</v></c>")
                    v.toString().isEmpty() -> Unit
                    else -> append("<c r=\"$ref\" t=\"inlineStr\"${if (header) " s=\"1\"" else ""}><is><t xml:space=\"preserve\">${xml(v.toString())}</t></is></c>")
                }
            }
            append("</row>")
        }
        val widths = sheet.header.indices.map { c -> minOf(60, maxOf(sheet.header[c].length, sheet.rows.maxOfOrNull { it.getOrNull(c)?.toString()?.length ?: 0 } ?: 0) + 2) }
        return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n" +
            "<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"1\" topLeftCell=\"A2\" activePane=\"bottomLeft\" state=\"frozen\"/></sheetView></sheetViews><cols>" +
            widths.mapIndexed { i, w -> "<col min=\"${i + 1}\" max=\"${i + 1}\" width=\"$w\" customWidth=\"1\"/>" }.joinToString("") +
            "</cols><sheetData>" + row(sheet.header, 1, true) + sheet.rows.mapIndexed { i, r -> row(r, i + 2, false) }.joinToString("") + "</sheetData></worksheet>"
    }

    private const val HEAD = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n"

    fun xlsx(sheet: Sheet, sheetName: String = "Notas e boletos"): ByteArray {
        val files = linkedMapOf(
            "[Content_Types].xml" to HEAD + "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/></Types>",
            "_rels/.rels" to HEAD + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>",
            "xl/workbook.xml" to HEAD + "<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"${xml(sheetName.take(31))}\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
            "xl/_rels/workbook.xml.rels" to HEAD + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>",
            "xl/styles.xml" to HEAD + "<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts><fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills><borders count=\"1\"><border/></borders><cellStyleXfs count=\"1\"><xf/></cellStyleXfs><cellXfs count=\"3\"><xf/><xf fontId=\"1\" applyFont=\"1\"/><xf numFmtId=\"4\" applyNumberFormat=\"1\"/></cellXfs></styleSheet>",
            "xl/worksheets/sheet1.xml" to sheetXml(sheet),
        )
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { z -> for ((name, body) in files) { z.putNextEntry(ZipEntry(name)); z.write(body.toByteArray(Charsets.UTF_8)); z.closeEntry() } }
        return out.toByteArray()
    }
}
