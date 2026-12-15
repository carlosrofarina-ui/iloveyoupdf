package com.iloveyoupdf.app.invoice

import java.text.Normalizer
import java.time.LocalDate

/**
 * One row per document, each field with its origin and confidence (same rules as the site's
 * web/src/lib/invoice/model.ts). No AI: codes are checked by their DVs, text by fixed rules.
 */
enum class Source { BARCODE, QR, TEXT, OCR, MANUAL }
enum class Confidence { HIGH, MEDIUM, LOW }
data class Cell(val value: String, val source: Source, val confidence: Confidence)

enum class Column { TYPE, ISSUER, ISSUER_DOC, RECIPIENT_DOC, TOTAL, DATE, DUE_DATE, NUMBER, SERIES, MODEL, UF, KEY, LINE, BANK, STATUS }

data class InvoiceRow(val id: Long, val origin: String, val docType: String, val cells: Map<Column, Cell>, val valid: Boolean) {
    /** The code itself identifies the document (dedupe). */
    val docKey: String get() = cells[Column.KEY]?.value?.filterNot { it == ' ' }?.ifBlank { null } ?: "row$id"
    val lowCount: Int get() = cells.values.count { it.confidence == Confidence.LOW }
}

data class Code(val raw: String, val qr: Boolean = false)
data class Evidence(val codes: List<Code>, val text: String? = null, val ocr: Boolean = false)

data class TextFields(
    val issuer: String? = null, val issuerDoc: String? = null, val recipientDoc: String? = null, val totalCents: Long? = null,
    val issueDate: String? = null, val dueDate: String? = null, val number: String? = null, val series: String? = null,
)

object InvoiceReader {
    private var seq = 0L
    private fun nextId() = synchronized(this) { ++seq }

    fun money(cents: Long) = "%d.%02d".format(cents / 100, cents % 100)

    fun parseAmount(s: String): Long? {
        val m = Regex("(\\d{1,3}(?:\\.\\d{3})*|\\d+),(\\d{2})(?!\\d)").find(s) ?: return null
        return m.groupValues[1].replace(".", "").toLong() * 100 + m.groupValues[2].toLong()
    }

    private fun norm(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").uppercase()
    private val DATE = Regex("(\\d{2})[/.-](\\d{2})[/.-](\\d{4})")
    private val DOC = Regex("\\b(\\d{2}\\.?\\d{3}\\.?\\d{3}/?\\d{4}-?\\d{2}|\\d{3}\\.?\\d{3}\\.?\\d{3}-?\\d{2})\\b")
    private fun digits(s: String) = Boletos.digits(s)

    private fun amountAfter(lines: List<String>, labels: Regex): Long? {
        for (i in lines.indices) {
            val m = labels.find(norm(lines[i])) ?: continue
            val v = parseAmount(lines[i].substring(minOf(m.range.last + 1, lines[i].length))) ?: lines.getOrNull(i + 1)?.let(::parseAmount)
            if (v != null) return v
        }
        return null
    }

    private fun dateAfter(lines: List<String>, labels: Regex): String? {
        for (i in lines.indices) {
            val m = labels.find(norm(lines[i])) ?: continue
            val d = DATE.find(lines[i].substring(m.range.first)) ?: lines.getOrNull(i + 1)?.let { DATE.find(it) } ?: continue
            return "${d.groupValues[3]}-${d.groupValues[2]}-${d.groupValues[1]}"
        }
        return null
    }

    fun parseDanfeText(text: String, issuerDocHint: String? = null): TextFields {
        val lines = text.lines().map { it.replace(Regex("\\s+"), " ").trim() }.filter { it.isNotEmpty() }
        val all = norm(lines.joinToString("\n"))
        var issuer = Regex("RECEBEMOS DE (.+?) OS PRODUTOS").find(all.replace('\n', ' '))?.groupValues?.get(1)?.trim()
        val issuerDoc = issuerDocHint ?: DOC.findAll(lines.joinToString("\n")).map { digits(it.groupValues[1]) }.firstOrNull { it.length == 14 }
        if (issuer == null && issuerDoc != null) {
            val i = lines.indexOfFirst { digits(it).contains(issuerDoc) }
            for (j in (i - 1) downTo maxOf(0, i - 3)) {
                val l = lines[j]
                if (Regex("[A-Za-zÀ-ú]{3}").containsMatchIn(l) && !Regex("DANFE|DOCUMENTO AUXILIAR|NOTA FISCAL|CNPJ|ENDERE|IDENTIFICA").containsMatchIn(norm(l))) { issuer = l; break }
            }
        }
        var recipient: String? = null
        val destAt = lines.indexOfFirst { Regex("DESTINATARIO|CONSUMIDOR\\s*(CPF|CNPJ|:)|CPF DO CONSUMIDOR").containsMatchIn(norm(it)) }
        if (destAt >= 0) for (l in lines.drop(destAt).take(6)) {
            recipient = DOC.findAll(l).map { digits(it.groupValues[1]) }.firstOrNull { it != issuerDoc }
            if (recipient != null) break
        }
        return TextFields(
            issuer = issuer, issuerDoc = issuerDoc, recipientDoc = recipient,
            totalCents = amountAfter(lines, Regex("VALOR TOTAL DA NOTA|VALOR A PAGAR|VALOR TOTAL R\\$|VALOR TOTAL DA NFC-?E|VALOR DO DOCUMENTO|\\(=\\) VALOR COBRADO")),
            issueDate = dateAfter(lines, Regex("DATA (DA|DE) EMISSAO|EMISSAO:?|DATA DO DOCUMENTO")),
            dueDate = dateAfter(lines, Regex("VENCIMENTO")),
            number = Regex("N[º°O.]\\s*:?\\s*(\\d{1,3}(?:\\.\\d{3})+|\\d{1,9})").find(all)?.groupValues?.get(1)?.replace(".", "")?.toLong()?.toString(),
            series = Regex("SERIE:?\\s*(\\d{1,3})").find(all)?.groupValues?.get(1)?.toInt()?.toString(),
        )
    }

    data class Found(val boletos: List<Boletos.Boleto>, val keys: List<NfeKeys.Key>, val qrs: List<NfeKeys.Qr>)

    /** Codes printed as text, any spacing; digits used by a match are never reused. */
    fun findCodes(text: String, ref: LocalDate = LocalDate.now()): Found {
        val boletos = mutableListOf<Boletos.Boleto>(); val keys = mutableListOf<NfeKeys.Key>(); val qrs = mutableListOf<NfeKeys.Qr>()
        val seen = mutableSetOf<String>()
        Regex("https?://\\S+[?&](p|chNFe)=\\S+", RegexOption.IGNORE_CASE).findAll(text).forEach { m ->
            NfeKeys.parseQr(m.value)?.let { if (seen.add(it.key)) qrs += it }
        }
        Regex("\\d[\\d .\\-\\n]{42,80}\\d").findAll(text).forEach { m ->
            val d = digits(m.value)
            val used = BooleanArray(d.length)
            for (len in listOf(48, 47, 44)) {
                var i = 0
                while (i + len <= d.length) {
                    if ((i until i + len).any { used[it] }) { i++; continue }
                    val w = d.substring(i, i + len)
                    if (len == 44) {
                        val k = (NfeKeys.parse(w) as? NfeKeys.Result.Ok)?.key
                        if (k != null && (k.model == "55" || k.model == "65")) {
                            for (j in i until i + len) used[j] = true
                            if (seen.add(w)) keys += k
                            i++; continue
                        }
                    }
                    val b = (Boletos.parse(w, ref) as? Boletos.Result.Ok)?.boleto
                    if (b != null) {
                        for (j in i until i + len) used[j] = true
                        if (seen.add(b.barcode)) boletos += b
                    }
                    i++
                }
            }
        }
        return Found(boletos, keys, qrs)
    }

    private fun cell(v: String, s: Source, c: Confidence) = Cell(v, s, c)

    private fun boletoRow(b: Boletos.Boleto, src: Source, origin: String, t: TextFields?, ts: Source): InvoiceRow {
        val c = linkedMapOf(
            Column.TYPE to cell(if (b.bank) "Boleto" else "Boleto de arrecadação" + (b.segmentName?.let { " ($it)" } ?: ""), src, Confidence.HIGH),
            Column.LINE to cell(b.lineFormatted, src, Confidence.HIGH),
            Column.KEY to cell(b.barcode, src, Confidence.HIGH),
            Column.STATUS to cell("ok", src, Confidence.HIGH),
        )
        b.bankCode?.let { c[Column.BANK] = cell(it + (b.bankName?.let { n -> " $n" } ?: ""), src, if (b.bankName != null) Confidence.HIGH else Confidence.MEDIUM) }
        if (b.valueCents != null && b.valueCents > 0) c[Column.TOTAL] = cell(money(b.valueCents), src, Confidence.HIGH)
        else t?.totalCents?.let { c[Column.TOTAL] = cell(money(it), ts, Confidence.MEDIUM) }
        val due = b.dueDate?.toString()
        if (due != null) c[Column.DUE_DATE] = cell(due, src, when { t?.dueDate == null -> Confidence.MEDIUM; t.dueDate == due -> Confidence.HIGH; else -> Confidence.LOW })
        else t?.dueDate?.let { c[Column.DUE_DATE] = cell(it, ts, Confidence.LOW) }
        t?.issuer?.let { c[Column.ISSUER] = cell(it, ts, Confidence.LOW) }
        return InvoiceRow(nextId(), origin, if (b.bank) "boleto" else "boleto-collection", c, true)
    }

    private fun nfeRow(k: NfeKeys.Key, src: Source, origin: String, qr: NfeKeys.Qr?, t: TextFields?, ts: Source): InvoiceRow {
        val nfce = k.model == "65"
        val c = linkedMapOf(
            Column.TYPE to cell(if (nfce) "NFC-e" else if (k.model == "55") "NF-e" else "Modelo ${k.model}", src, Confidence.HIGH),
            Column.KEY to cell(NfeKeys.formatKey(k.key), src, Confidence.HIGH),
            Column.ISSUER_DOC to cell(NfeKeys.formatDoc(k.issuerDoc), src, Confidence.HIGH),
            Column.MODEL to cell(k.model, src, Confidence.HIGH), Column.SERIES to cell(k.series, src, Confidence.HIGH),
            Column.NUMBER to cell(k.number, src, Confidence.HIGH), Column.UF to cell(k.uf, src, Confidence.HIGH),
            Column.STATUS to cell("ok", src, Confidence.HIGH),
        )
        c[Column.DATE] = when {
            qr?.issueDate != null -> cell(qr.issueDate, Source.QR, Confidence.HIGH)
            t?.issueDate?.startsWith(k.yearMonth) == true -> cell(t.issueDate, ts, Confidence.HIGH)
            qr?.issueDay != null -> cell("${k.yearMonth}-${qr.issueDay}", Source.QR, Confidence.HIGH)
            t?.issueDate != null -> cell(t.issueDate, ts, Confidence.LOW)
            else -> cell(k.yearMonth, src, Confidence.MEDIUM)
        }
        if (qr?.totalCents != null) c[Column.TOTAL] = cell(money(qr.totalCents), Source.QR, Confidence.HIGH)
        else t?.totalCents?.let { c[Column.TOTAL] = cell(money(it), ts, Confidence.MEDIUM) }
        if (qr?.recipientDoc != null) c[Column.RECIPIENT_DOC] = cell(NfeKeys.formatDoc(qr.recipientDoc), Source.QR, Confidence.HIGH)
        else t?.recipientDoc?.let { c[Column.RECIPIENT_DOC] = cell(NfeKeys.formatDoc(it), ts, Confidence.MEDIUM) }
        t?.issuer?.let { c[Column.ISSUER] = cell(it, ts, Confidence.MEDIUM) }
        return InvoiceRow(nextId(), origin, if (nfce) "nfce" else "nfe", c, true)
    }

    private fun looksLikeQr(s: String) = s.startsWith("http", true) || s.contains("chNFe=") || s.contains('|')

    fun rows(ev: Evidence, origin: String, ref: LocalDate = LocalDate.now()): List<InvoiceRow> {
        val ts = if (ev.ocr) Source.OCR else Source.TEXT
        val qrs = mutableListOf<NfeKeys.Qr>()
        val keys = mutableListOf<Pair<NfeKeys.Key, Source>>()
        val boletos = mutableListOf<Pair<Boletos.Boleto, Source>>()
        for (c in ev.codes) {
            val q = if (c.qr || looksLikeQr(c.raw)) NfeKeys.parseQr(c.raw) else null
            if (q != null) { qrs += q; continue }
            val k = (NfeKeys.parse(c.raw) as? NfeKeys.Result.Ok)?.key
            if (k != null) { keys += k to Source.BARCODE; continue }
            val b = (Boletos.parse(c.raw, ref) as? Boletos.Result.Ok)?.boleto
            if (b != null) boletos += b to Source.BARCODE
        }
        ev.text?.let { text ->
            val f = findCodes(text, ref)
            qrs += f.qrs; f.keys.forEach { keys += it to ts }; f.boletos.forEach { boletos += it to ts }
        }
        val single = (qrs.map { it.key } + keys.map { it.first.key } + boletos.map { it.first.barcode }).toSet().size <= 1
        val out = mutableListOf<InvoiceRow>()
        val done = mutableSetOf<String>()
        for (q in qrs) {
            if (!done.add(q.key)) continue
            val k = (NfeKeys.parse(q.key) as? NfeKeys.Result.Ok)?.key ?: continue
            out += nfeRow(k, Source.QR, origin, q, if (single) ev.text?.let { parseDanfeText(it, k.issuerDoc) } else null, ts)
        }
        for ((k, s) in keys) if (done.add(k.key)) out += nfeRow(k, s, origin, null, if (single) ev.text?.let { parseDanfeText(it, k.issuerDoc) } else null, ts)
        for ((b, s) in boletos) if (done.add(b.barcode)) out += boletoRow(b, s, origin, if (single) ev.text?.let { parseDanfeText(it) } else null, ts)
        if (out.isEmpty() && !ev.text.isNullOrBlank()) {
            val t = parseDanfeText(ev.text)
            val c = linkedMapOf(Column.TYPE to cell("?", ts, Confidence.LOW), Column.STATUS to cell("no-code", ts, Confidence.LOW))
            t.issuer?.let { c[Column.ISSUER] = cell(it, ts, Confidence.LOW) }
            t.issuerDoc?.let { c[Column.ISSUER_DOC] = cell(NfeKeys.formatDoc(it), ts, Confidence.LOW) }
            t.recipientDoc?.let { c[Column.RECIPIENT_DOC] = cell(NfeKeys.formatDoc(it), ts, Confidence.LOW) }
            t.totalCents?.let { c[Column.TOTAL] = cell(money(it), ts, Confidence.LOW) }
            t.issueDate?.let { c[Column.DATE] = cell(it, ts, Confidence.LOW) }
            t.dueDate?.let { c[Column.DUE_DATE] = cell(it, ts, Confidence.LOW) }
            t.number?.let { c[Column.NUMBER] = cell(it, ts, Confidence.LOW) }
            out += InvoiceRow(nextId(), origin, "unknown", c, false)
        }
        return out
    }

    sealed interface Typed { data class Row(val row: InvoiceRow) : Typed; data class Bad(val error: Boletos.Error) : Typed }

    /** A typed/pasted code: linha digitável, barcode digits, chave or QR link. */
    fun typed(input: String, origin: String, ref: LocalDate = LocalDate.now()): Typed {
        val s = input.trim()
        if (looksLikeQr(s)) NfeKeys.parseQr(s)?.let { return Typed.Row(rows(Evidence(listOf(Code(s, qr = true))), origin, ref).first()) }
        val k = NfeKeys.parse(s)
        if (k is NfeKeys.Result.Ok) return Typed.Row(nfeRow(k.key, Source.MANUAL, origin, null, null, Source.TEXT))
        val b = Boletos.parse(s, ref)
        if (b is Boletos.Result.Ok) return Typed.Row(boletoRow(b.boleto, Source.MANUAL, origin, null, Source.TEXT))
        val ke = (k as NfeKeys.Result.Bad).error; val be = (b as Boletos.Result.Bad).error
        return Typed.Bad(if (ke == Boletos.Error.DV || be == Boletos.Error.DV) Boletos.Error.DV else be)
    }

    /** Rows → sheet: the total becomes a number, dates dd/mm/yyyy, the input's name last. */
    fun sheet(rows: List<InvoiceRow>, header: List<String>, status: (Boolean) -> String): Sheet {
        val body = rows.map { r ->
            Column.entries.map { c ->
                val v = r.cells[c]?.value ?: ""
                when {
                    c == Column.STATUS -> status(r.valid)
                    c == Column.TOTAL && Regex("^\\d+(\\.\\d+)?$").matches(v) -> v.toDouble()
                    (c == Column.DATE || c == Column.DUE_DATE) && Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(v) -> "${v.substring(8)}/${v.substring(5, 7)}/${v.substring(0, 4)}"
                    else -> v
                }
            } + r.origin
        }
        return Sheet(header, body)
    }
}
