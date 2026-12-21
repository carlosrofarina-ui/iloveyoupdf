package com.iloveyoupdf.app.danfe

import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.google.zxing.qrcode.encoder.Encoder
import com.iloveyoupdf.app.invoice.NfeKeys
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDFont
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.util.Matrix
import java.io.OutputStream
import java.text.Normalizer

/**
 * DANFE preview (A4 portrait) drawn with PdfBox on the device, same layout as the site's
 * web/src/lib/danfe/render.ts. Every page says it is an auxiliary view, not the official DANFE.
 */
object DanfeRenderer {
    const val DISCLAIMER = "Visualização auxiliar gerada a partir do XML (iloveyoupdf). Não substitui o DANFE oficial emitido pelo contribuinte; confira a autenticidade no portal da NF-e."
    private const val W = 595.28f
    private const val H = 841.89f
    private const val M = 14f
    private const val CW = W - 2 * M
    private const val FOOT = 54f
    private const val ADIC_H = 86f
    private val F: PDFont get() = PDType1Font.HELVETICA
    private val B: PDFont get() = PDType1Font.HELVETICA_BOLD
    private const val WINANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"

    /* ---------- text helpers (pure, unit tested) ---------- */
    fun safe(s: String): String = buildString {
        val n = Normalizer.normalize(s, Normalizer.Form.NFC).replace('\r', ' ').replace('\t', ' ')
        var i = 0
        while (i < n.length) {
            val cp = n.codePointAt(i)
            val ch = String(Character.toChars(cp))
            i += Character.charCount(cp)
            when {
                ch == "\n" || cp in 0x20..0x7e || cp in 0xa0..0xff || WINANSI_EXTRA.contains(ch) -> append(ch)
                else -> {
                    val base = Normalizer.normalize(ch, Normalizer.Form.NFD).replace(Regex("[\\u0300-\\u036f]"), "")
                    append(if (base.isNotEmpty() && base.all { it.code in 0x20..0x7e }) base else "?")
                }
            }
        }
    }
    fun money(v: String, dec: Int = 2): String {
        val d = v.toBigDecimalOrNull() ?: return ""
        val s = d.setScale(dec, java.math.RoundingMode.HALF_UP).toPlainString()
        val neg = s.startsWith("-")
        val (i, f) = s.removePrefix("-").split('.').let { it[0] to it.getOrElse(1) { "" } }
        val grouped = i.reversed().chunked(3).joinToString(".").reversed()
        return (if (neg) "-" else "") + grouped + if (dec > 0) ",$f" else ""
    }
    private fun qty(v: String) = money(v, (v.substringAfter('.', "").trimEnd('0').length).coerceIn(2, 4))
    fun date(v: String) = if (Regex("^\\d{4}-\\d{2}-\\d{2}").containsMatchIn(v)) "${v.substring(8, 10)}/${v.substring(5, 7)}/${v.substring(0, 4)}" else ""
    fun time(v: String) = Regex("T(\\d{2}:\\d{2}:\\d{2})").find(v)?.groupValues?.get(1) ?: ""
    private fun cep(v: String) = if (v.length == 8) "${v.substring(0, 5)}-${v.substring(5)}" else v
    private fun doc(v: String) = NfeKeys.formatDoc(v)
    private fun nf(n: String) = n.padStart(9, '0').chunked(3).joinToString(".")
    private fun w(font: PDFont, s: String, size: Float) = font.getStringWidth(s) / 1000f * size

    private fun fit(font: PDFont, s: String, size: Float, width: Float): String {
        var t = safe(s).replace('\n', ' ')
        if (w(font, t, size) <= width) return t
        while (t.isNotEmpty() && w(font, "$t…", size) > width) t = t.dropLast(1)
        return "$t…"
    }
    fun wrap(font: PDFont, s: String, size: Float, width: Float): List<String> {
        val out = mutableListOf<String>()
        for (para in safe(s).split('\n')) {
            var line = ""
            for (word in para.split(Regex("\\s+")).filter { it.isNotEmpty() }) {
                val tryLine = if (line.isEmpty()) word else "$line $word"
                if (w(font, tryLine, size) <= width) { line = tryLine; continue }
                if (line.isNotEmpty()) out += line
                line = word
                while (w(font, line, size) > width && line.length > 1) {
                    var k = line.length
                    while (k > 1 && w(font, line.substring(0, k), size) > width) k--
                    out += line.substring(0, k); line = line.substring(k)
                }
            }
            out += line
        }
        return out
    }

    /* ---------- drawing on one page, y measured from the top ---------- */
    private enum class Align { L, C, R }
    private class Pg(val cs: PDPageContentStream) {
        fun text(s: String, x: Float, y: Float, size: Float, bold: Boolean = false, width: Float? = null, align: Align = Align.L, gray: Float = 0f) {
            val font = if (bold) B else F
            val t = if (width != null) fit(font, s, size, width) else safe(s).replace('\n', ' ')
            if (t.isEmpty()) return
            val tw = w(font, t, size)
            val dx = when { width == null -> 0f; align == Align.C -> (width - tw) / 2; align == Align.R -> width - tw; else -> 0f }
            cs.beginText(); cs.setNonStrokingColor(gray, gray, gray); cs.setFont(font, size)
            cs.newLineAtOffset(x + dx, H - y - size); cs.showText(t); cs.endText()
        }
        fun rect(x: Float, y: Float, width: Float, h: Float) { cs.setStrokingColor(0f, 0f, 0f); cs.setLineWidth(0.6f); cs.addRect(x, H - y - h, width, h); cs.stroke() }
        fun fill(x: Float, y: Float, width: Float, h: Float) { cs.setNonStrokingColor(0f, 0f, 0f); cs.addRect(x, H - y - h, width, h); cs.fill() }
        fun line(x1: Float, y1: Float, x2: Float, y2: Float, gray: Float = 0.35f, width: Float = 0.4f) {
            cs.setStrokingColor(gray, gray, gray); cs.setLineWidth(width); cs.moveTo(x1, H - y1); cs.lineTo(x2, H - y2); cs.stroke()
        }
        fun field(x: Float, y: Float, width: Float, h: Float, label: String, value: String, align: Align = Align.L, bold: Boolean = false, size: Float = 7.5f) {
            rect(x, y, width, h)
            text(label, x + 2, y + 1.5f, 5f, width = width - 4, gray = 0.35f)
            text(value, x + 2, y + h - size - 2.5f, size, bold, width - 4, align)
        }
        /** Cells by relative weight. */
        fun row(y: Float, h: Float, cells: List<Triple<String, String, Float>>, aligns: Map<Int, Align> = emptyMap()) {
            val total = cells.sumOf { it.third.toDouble() }.toFloat()
            var x = M
            cells.forEachIndexed { i, (l, v, cw) -> val ww = cw / total * CW; field(x, y, ww, h, l, v, aligns[i] ?: Align.L); x += ww }
        }
        fun section(y: Float, title: String) = text(title, M, y + 1, 6f, bold = true)
    }

    private fun barcode(p: Pg, data: String, x: Float, y: Float, width: Float, h: Float) {
        val mods = Code128.widths(data)
        val unit = width / mods.sum()
        var cx = x
        mods.forEachIndexed { i, n -> if (i % 2 == 0) p.fill(cx, y, n * unit, h); cx += n * unit }
    }
    private fun qr(p: Pg, data: String, x: Float, y: Float, size: Float) {
        val m = Encoder.encode(data, ErrorCorrectionLevel.M, mapOf(EncodeHintType.CHARACTER_SET to "UTF-8")).matrix
        val u = size / (m.width + 8)
        for (r in 0 until m.height) for (k in 0 until m.width) if (m.get(k, r).toInt() == 1) p.fill(x + (k + 4) * u, y + (r + 4) * u, u + 0.02f, u + 0.02f)
    }
    private fun stamp(p: Pg, d: Danfe) {
        val label = when {
            d.env == "2" -> "SEM VALOR FISCAL"
            DanfeWarning.NO_PROTOCOL in d.warnings -> "SEM PROTOCOLO DE AUTORIZAÇÃO"
            DanfeWarning.NOT_AUTHORIZED in d.warnings -> "NÃO AUTORIZADA"
            else -> return
        }
        val size = if (label.length > 18) 34f else 54f
        val tw = w(B, safe(label), size)
        p.cs.beginText(); p.cs.setNonStrokingColor(0.85f, 0.85f, 0.85f); p.cs.setFont(B, size)
        p.cs.setTextMatrix(Matrix.getRotateInstance(Math.PI / 4, W / 2 - tw / 2 * 0.7f, H / 2 - tw / 2 * 0.7f))
        p.cs.showText(safe(label)); p.cs.endText()
    }
    private fun footer(p: Pg, page: Int, pages: Int) {
        wrap(F, DISCLAIMER, 6f, CW - 50).forEachIndexed { i, l -> p.text(l, M, H - M - FOOT + 4 + i * 7.5f, 6f, gray = 0.35f) }
        p.text("$page/$pages", W - M - 40, H - M - FOOT + 4, 6f, width = 40f, align = Align.R, gray = 0.35f)
    }

    /* ---------- NF-e (55) ---------- */
    private class Col(val label: String, val w: Float, val align: Align, val get: (Item) -> String)
    private val COLS = listOf(
        Col("CÓDIGO", 50f, Align.L) { it.code }, Col("DESCRIÇÃO DO PRODUTO / SERVIÇO", 151f, Align.L) { it.desc }, Col("NCM/SH", 38f, Align.C) { it.ncm },
        Col("CST", 22f, Align.C) { it.cst }, Col("CFOP", 24f, Align.C) { it.cfop }, Col("UN", 22f, Align.C) { it.unit }, Col("QUANT.", 38f, Align.R) { qty(it.qty) },
        Col("V. UNIT.", 42f, Align.R) { qty(it.unitPrice) }, Col("V. TOTAL", 42f, Align.R) { money(it.total) }, Col("BC ICMS", 38f, Align.R) { money(it.bcIcms) },
        Col("V. ICMS", 32f, Align.R) { money(it.vIcms) }, Col("V. IPI", 28f, Align.R) { money(it.vIpi) }, Col("%ICMS", 22f, Align.R) { money(it.pIcms) },
        Col("%IPI", 18f, Align.R) { money(it.pIpi) },
    )
    private const val ITEM_SIZE = 6f
    private const val ITEM_LH = 7.2f

    private fun header55(p: Pg, d: Danfe, y0: Float, page: Int, pages: Int): Float {
        var y = y0
        val h = 112f; val ew = 232f; val dw = 106f; val kw = CW - ew - dw
        p.rect(M, y, ew, h)
        p.text("IDENTIFICAÇÃO DO EMITENTE", M + 2, y + 2, 5f, gray = 0.35f)
        var ty = y + 14
        for (l in wrap(B, d.issuer.name, 10f, ew - 10).take(3)) { p.text(l, M + 5, ty, 10f, true, ew - 10, Align.C); ty += 12 }
        ty += 3
        val addr = listOf(d.issuer.street, d.issuer.district, "${d.issuer.city} - ${d.issuer.uf}", if (d.issuer.cep.isNotEmpty()) "CEP ${cep(d.issuer.cep)}" else "",
            if (d.issuer.phone.isNotEmpty()) "Fone ${d.issuer.phone}" else "").filter { it.isNotEmpty() }.joinToString(" · ")
        for (l in wrap(F, addr, 7f, ew - 10).take(5)) { p.text(l, M + 5, ty, 7f, width = ew - 10, align = Align.C); ty += 9 }
        val dx = M + ew
        p.rect(dx, y, dw, h)
        p.text("DANFE", dx, y + 6, 13f, true, dw, Align.C)
        p.text("Documento Auxiliar da", dx, y + 22, 6.5f, width = dw, align = Align.C)
        p.text("Nota Fiscal Eletrônica", dx, y + 30, 6.5f, width = dw, align = Align.C)
        p.text("0 - ENTRADA", dx + 8, y + 44, 6.5f); p.text("1 - SAÍDA", dx + 8, y + 53, 6.5f)
        p.rect(dx + dw - 26, y + 43, 16f, 16f); p.text(d.direction, dx + dw - 26, y + 46, 11f, true, 16f, Align.C)
        p.text("Nº ${nf(d.number)}", dx, y + 68, 8.5f, true, dw, Align.C)
        p.text("SÉRIE ${d.series.padStart(3, '0')}", dx, y + 80, 8.5f, true, dw, Align.C)
        p.text("FOLHA $page/$pages", dx, y + 94, 7.5f, width = dw, align = Align.C)
        val kx = dx + dw
        p.rect(kx, y, kw, 46f)
        barcode(p, d.key, kx + 10, y + 6, kw - 20, 34f)
        p.field(kx, y + 46, kw, 24f, "CHAVE DE ACESSO", NfeKeys.formatKey(d.key), Align.C, true, 7.6f)
        p.rect(kx, y + 70, kw, h - 70)
        p.text("Consulta de autenticidade no portal nacional da NF-e", kx, y + 79, 7f, width = kw, align = Align.C)
        p.text("www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora", kx, y + 89, 7f, width = kw, align = Align.C)
        y += h
        val prot = d.protocol?.let { "${it.number}  ${date(it.at)} ${time(it.at)}" } ?: "SEM PROTOCOLO NO XML"
        p.row(y, 22f, listOf(Triple("NATUREZA DA OPERAÇÃO", d.natOp, 0.6f), Triple("PROTOCOLO DE AUTORIZAÇÃO DE USO", prot, 0.4f)), mapOf(1 to Align.C)); y += 22
        p.row(y, 22f, listOf(Triple("INSCRIÇÃO ESTADUAL", d.issuer.ie, 1f), Triple("INSCRIÇÃO ESTADUAL DO SUBST. TRIBUT.", d.issuerIest, 1f),
            Triple(if (d.issuer.doc.length == 11) "CPF" else "CNPJ", doc(d.issuer.doc), 1f)))
        return y + 22
    }

    private fun itemHeight(it: Item) = wrap(F, it.desc, ITEM_SIZE, COLS[1].w - 4).size * ITEM_LH + 3

    private fun blocks55(p: Pg, d: Danfe, y0: Float): Float {
        var y = y0
        val r = d.recipient
        p.section(y, "DESTINATÁRIO / REMETENTE"); y += 9
        p.row(y, 22f, listOf(Triple("NOME / RAZÃO SOCIAL", r?.name ?: "", 0.55f), Triple("CNPJ / CPF", r?.let { doc(it.doc) } ?: "", 0.27f), Triple("DATA DA EMISSÃO", date(d.issuedAt), 0.18f)), mapOf(1 to Align.C, 2 to Align.C)); y += 22
        p.row(y, 22f, listOf(Triple("ENDEREÇO", r?.street ?: "", 0.45f), Triple("BAIRRO / DISTRITO", r?.district ?: "", 0.25f), Triple("CEP", r?.let { cep(it.cep) } ?: "", 0.12f),
            Triple("DATA DA SAÍDA/ENTRADA", date(d.exitAt), 0.18f)), mapOf(2 to Align.C, 3 to Align.C)); y += 22
        p.row(y, 22f, listOf(Triple("MUNICÍPIO", r?.city ?: "", 0.35f), Triple("FONE / FAX", r?.phone ?: "", 0.2f), Triple("UF", r?.uf ?: "", 0.06f),
            Triple("INSCRIÇÃO ESTADUAL", r?.ie ?: "", 0.21f), Triple("HORA DA SAÍDA/ENTRADA", time(d.exitAt), 0.18f)), mapOf(2 to Align.C, 4 to Align.C)); y += 22
        val bills = d.bills.ifEmpty { if (d.invoiceNet != null) listOf(Bill(d.invoiceNumber ?: "", "", d.invoiceNet)) else emptyList() }
        if (bills.isNotEmpty()) {
            p.section(y + 2, "FATURA / DUPLICATAS"); y += 11
            val cw = CW / 6
            for ((rowIdx, chunk) in bills.chunked(6).take(3).withIndex()) {
                chunk.forEachIndexed { k, b ->
                    val x = M + k * cw
                    p.rect(x, y, cw, 24f)
                    p.text("Nº ${b.number}", x + 2, y + 2, 6f, width = cw - 4)
                    p.text("Venc. ${date(b.due)}", x + 2, y + 9, 6f, width = cw - 4)
                    p.text("R$ ${money(b.value)}", x + 2, y + 16, 6f, true, cw - 4)
                }
                y += 24
                if (rowIdx == 2) break
            }
        }
        val t = { k: String -> money(d.totals[k] ?: "") }
        val right = (0..5).associateWith { Align.R }
        p.section(y + 2, "CÁLCULO DO IMPOSTO"); y += 11
        p.row(y, 22f, listOf(Triple("BASE DE CÁLC. DO ICMS", t("vBC"), 1f), Triple("VALOR DO ICMS", t("vICMS"), 1f), Triple("BASE DE CÁLC. ICMS S.T.", t("vBCST"), 1f),
            Triple("VALOR DO ICMS SUBST.", t("vST"), 1f), Triple("V. APROX. TRIBUTOS", t("vTotTrib"), 1f), Triple("VALOR TOTAL DOS PRODUTOS", t("vProd"), 1f)), right); y += 22
        p.row(y, 22f, listOf(Triple("VALOR DO FRETE", t("vFrete"), 1f), Triple("VALOR DO SEGURO", t("vSeg"), 1f), Triple("DESCONTO", t("vDesc"), 1f),
            Triple("OUTRAS DESPESAS", t("vOutro"), 1f), Triple("VALOR TOTAL DO IPI", t("vIPI"), 1f), Triple("VALOR TOTAL DA NOTA", t("vNF"), 1f)), right); y += 22
        val tr = d.transport
        p.section(y + 2, "TRANSPORTADOR / VOLUMES TRANSPORTADOS"); y += 11
        p.row(y, 22f, listOf(Triple("NOME / RAZÃO SOCIAL", tr.name, 190f), Triple("FRETE POR CONTA", NfeXml.FREIGHT[tr.mode] ?: tr.mode, 95f), Triple("CÓDIGO ANTT", tr.rntc, 62f),
            Triple("PLACA DO VEÍCULO", tr.plate, 60f), Triple("UF", tr.plateUf, 25f), Triple("CNPJ / CPF", if (tr.doc.isNotEmpty()) doc(tr.doc) else "", 135f)), mapOf(4 to Align.C)); y += 22
        p.row(y, 22f, listOf(Triple("ENDEREÇO", tr.address, 250f), Triple("MUNICÍPIO", tr.city, 160f), Triple("UF", tr.uf, 25f), Triple("INSCRIÇÃO ESTADUAL", tr.ie, 132f)), mapOf(2 to Align.C)); y += 22
        val vs = tr.volumes
        fun sum(get: (Volume) -> String, dec: Int) = if (vs.any { get(it).isNotEmpty() }) money(vs.sumOf { get(it).toBigDecimalOrNull() ?: java.math.BigDecimal.ZERO }.toPlainString(), dec) else ""
        fun join(get: (Volume) -> String) = vs.map(get).filter { it.isNotEmpty() }.distinct().joinToString(", ")
        p.row(y, 22f, listOf(Triple("QUANTIDADE", sum({ it.qty }, 0), 1f), Triple("ESPÉCIE", join { it.kind }, 1f), Triple("MARCA", join { it.brand }, 1f),
            Triple("NUMERAÇÃO", join { it.numbering }, 1f), Triple("PESO BRUTO", sum({ it.gross }, 3), 1f), Triple("PESO LÍQUIDO", sum({ it.net }, 3), 1f)), mapOf(0 to Align.R, 4 to Align.R, 5 to Align.R))
        return y + 22
    }

    private fun canhoto(p: Pg, d: Danfe, y: Float): Float {
        val rw = 100f; val lw = CW - rw
        p.rect(M, y, lw, 20f)
        val msg = "RECEBEMOS DE ${d.issuer.name} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO. EMISSÃO: ${date(d.issuedAt)} · VALOR TOTAL: R$ ${money(d.totals["vNF"] ?: "")}" +
            (d.recipient?.let { " · DESTINATÁRIO: ${it.name}" } ?: "")
        wrap(F, msg, 5.5f, lw - 6).take(3).forEachIndexed { i, l -> p.text(l, M + 3, y + 2 + i * 6, 5.5f) }
        p.field(M, y + 20, 110f, 20f, "DATA DE RECEBIMENTO", "")
        p.field(M + 110, y + 20, lw - 110, 20f, "IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR", "")
        p.rect(M + lw, y, rw, 40f)
        p.text("NF-e", M + lw, y + 4, 10f, true, rw, Align.C)
        p.text("Nº ${nf(d.number)}", M + lw, y + 17, 8f, true, rw, Align.C)
        p.text("SÉRIE ${d.series.padStart(3, '0')}", M + lw, y + 28, 8f, true, rw, Align.C)
        var x = M
        while (x < M + CW) { p.line(x, y + 45, x + 3, y + 45, width = 0.5f); x += 6 }
        return y + 50
    }

    private fun additional(p: Pg, d: Danfe, y0: Float) {
        var y = y0
        p.section(y, "DADOS ADICIONAIS"); y += 9
        val lw = CW * 0.66f
        p.rect(M, y, lw, ADIC_H - 9); p.rect(M + lw, y, CW - lw, ADIC_H - 9)
        p.text("INFORMAÇÕES COMPLEMENTARES", M + 2, y + 1.5f, 5f, gray = 0.35f)
        p.text("RESERVADO AO FISCO", M + lw + 2, y + 1.5f, 5f, gray = 0.35f)
        val max = ((ADIC_H - 18) / 6.6f).toInt()
        val cpl = wrap(F, d.extraInfo, 5.8f, lw - 6)
        cpl.take(max).forEachIndexed { i, l -> p.text(if (i == max - 1 && cpl.size > max) "$l (continua no XML)" else l, M + 3, y + 8 + i * 6.6f, 5.8f, width = lw - 6) }
        wrap(F, d.fiscoInfo, 5.8f, CW - lw - 6).take(max).forEachIndexed { i, l -> p.text(l, M + lw + 3, y + 8 + i * 6.6f, 5.8f) }
    }

    /** Splits item indices into pages given the room on the first and on the next pages. */
    internal fun paginate(heights: List<Float>, first: Float, next: Float): List<List<Int>> {
        val pages = mutableListOf(mutableListOf<Int>())
        var left = first
        heights.forEachIndexed { i, h ->
            if (h > left && pages.last().isNotEmpty()) { pages += mutableListOf<Int>(); left = next }
            pages.last().add(i); left -= h
        }
        return pages
    }

    private fun page(doc: PDDocument, draw: (Pg) -> Unit) {
        val pg = PDPage(PDRectangle(W, H))
        doc.addPage(pg)
        PDPageContentStream(doc, pg).use { draw(Pg(it)) }
    }

    private fun render55(doc: PDDocument, d: Danfe) {
        val heights = d.items.map(::itemHeight)
        val billsRows = if (d.bills.isNotEmpty() || d.invoiceNet != null) minOf(3, (maxOf(1, d.bills.size) + 5) / 6) else 0
        val firstBlocks = 50 + 112 + 44 + 9 + 66 + (if (billsRows > 0) 11 + 24 * billsRows else 0) + 11 + 44 + 11 + 66 + 11
        val firstAvail = H - M - FOOT - ADIC_H - 4 - (M + firstBlocks + 14)
        val nextAvail = H - M - FOOT - 4 - (M + 112 + 44 + 11 + 14)
        val pages = paginate(heights, firstAvail, nextAvail)
        pages.forEachIndexed { pi, idx ->
            page(doc) { p ->
                stamp(p, d)
                var y = M
                if (pi == 0) y = canhoto(p, d, y)
                y = header55(p, d, y, pi + 1, pages.size)
                if (pi == 0) y = blocks55(p, d, y)
                p.section(y + 2, "DADOS DOS PRODUTOS / SERVIÇOS"); y += 11
                val top = y
                var x = M
                for (c in COLS) {
                    p.rect(x, y, c.w, 14f)
                    wrap(F, c.label, 5f, c.w - 2).take(2).forEachIndexed { i, l -> p.text(l, x + 1, y + 2 + i * 5.5f, 5f, width = c.w - 2, align = Align.C, gray = 0.35f) }
                    x += c.w
                }
                y += 14
                for (i in idx) {
                    val item = d.items[i]; val h = heights[i]
                    x = M
                    for ((ci, c) in COLS.withIndex()) {
                        p.line(x, y, x, y + h)
                        if (ci == 1) wrap(F, item.desc, ITEM_SIZE, c.w - 4).forEachIndexed { k, l -> p.text(l, x + 2, y + 1.5f + k * ITEM_LH, ITEM_SIZE) }
                        else p.text(c.get(item), x + 1.5f, y + 1.5f, ITEM_SIZE, width = c.w - 3, align = c.align)
                        x += c.w
                    }
                    p.line(x, y, x, y + h)
                    p.line(M, y + h, M + CW, y + h, gray = 0.85f, width = 0.2f)
                    y += h
                }
                p.rect(M, top, CW, y - top)
                if (pi == 0) additional(p, d, H - M - FOOT - ADIC_H)
                footer(p, pi + 1, pages.size)
            }
        }
    }

    /* ---------- NFC-e (65) ---------- */
    private val NCOLS = listOf(
        Col("CÓDIGO", 70f, Align.L) { it.code }, Col("DESCRIÇÃO", 247f, Align.L) { it.desc }, Col("QTDE", 55f, Align.R) { qty(it.qty) },
        Col("UN", 30f, Align.C) { it.unit }, Col("VL. UNIT.", 80f, Align.R) { qty(it.unitPrice) }, Col("VL. TOTAL", 85f, Align.R) { money(it.total) },
    )
    private fun render65(doc: PDDocument, d: Danfe) {
        val heights = d.items.map { wrap(F, it.desc, 7f, NCOLS[1].w - 4).size * 8.5f + 4 }
        val head = 96f
        val avail = H - 2 * M - FOOT - head - 16
        val pages = paginate(heights, avail, avail).toMutableList()
        val usedLast = pages.last().sumOf { heights[it].toDouble() }.toFloat()
        if (avail - usedLast < 300f) pages += mutableListOf<Int>()
        pages.forEachIndexed { pi, idx ->
            page(doc) { p ->
                stamp(p, d)
                var y = M
                p.rect(M, y, CW, head)
                p.text(d.issuer.name, M, y + 8, 11f, true, CW, Align.C)
                p.text("${if (d.issuer.doc.length == 11) "CPF" else "CNPJ"} ${doc(d.issuer.doc)}${if (d.issuer.ie.isNotEmpty()) "   IE ${d.issuer.ie}" else ""}", M, y + 23, 7.5f, width = CW, align = Align.C)
                p.text(listOf(d.issuer.street, d.issuer.district, "${d.issuer.city} - ${d.issuer.uf}", if (d.issuer.cep.isNotEmpty()) "CEP ${cep(d.issuer.cep)}" else "").filter { it.isNotEmpty() }.joinToString(" · "),
                    M + 6, y + 34, 7f, width = CW - 12, align = Align.C)
                p.line(M, y + 46, M + CW, y + 46, 0f, 0.5f)
                p.text("DANFE NFC-e - Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica", M, y + 52, 8.5f, true, CW, Align.C)
                p.text("NFC-e nº ${nf(d.number)}   Série ${d.series.padStart(3, '0')}   Emissão ${date(d.issuedAt)} ${time(d.issuedAt)}   Folha ${pi + 1}/${pages.size}", M, y + 66, 7.5f, width = CW, align = Align.C)
                if (d.emissionType != "1") p.text("EMITIDA EM CONTINGÊNCIA", M, y + 79, 8f, true, CW, Align.C)
                else if (d.env == "2") p.text("EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL", M, y + 79, 8f, true, CW, Align.C)
                y += head + 6
                var x = M
                for (c in NCOLS) { p.text(c.label, x + 2, y, 6.5f, true, c.w - 4, c.align); x += c.w }
                y += 10
                p.line(M, y, M + CW, y, 0f)
                y += 3
                for (i in idx) {
                    x = M
                    for ((ci, c) in NCOLS.withIndex()) {
                        if (ci == 1) wrap(F, d.items[i].desc, 7f, c.w - 4).forEachIndexed { k, l -> p.text(l, x + 2, y + k * 8.5f, 7f) }
                        else p.text(c.get(d.items[i]), x + 2, y, 7f, width = c.w - 4, align = c.align)
                        x += c.w
                    }
                    y += heights[i]
                }
                if (pi == pages.size - 1) tail65(p, d, y + 4)
                footer(p, pi + 1, pages.size)
            }
        }
    }
    private fun tail65(p: Pg, d: Danfe, y0: Float) {
        var y = y0
        fun kv(k: String, v: String, bold: Boolean = false) { p.text(k, M + 2, y, 8f, bold); p.text(v, M + CW - 202, y, 8f, bold, 200f, Align.R) }
        val t = { k: String -> d.totals[k] ?: "" }
        val num = { k: String -> t(k).toBigDecimalOrNull() ?: java.math.BigDecimal.ZERO }
        p.line(M, y, M + CW, y, 0f); y += 5
        kv("Qtde. total de itens", d.items.size.toString()); y += 11
        kv("Valor total R$", money(t("vProd"))); y += 11
        if (num("vDesc").signum() != 0) { kv("Descontos R$", money(t("vDesc"))); y += 11 }
        val extra = num("vFrete") + num("vOutro") + num("vSeg")
        if (extra.signum() != 0) { kv("Acréscimos R$", money(extra.toPlainString())); y += 11 }
        kv("Valor a pagar R$", money(t("vNF")), true); y += 14
        kv("FORMA DE PAGAMENTO", "VALOR PAGO R$", true); y += 11
        for (pay in d.payments) { kv(NfeXml.PAYMENT[pay.kind] ?: "Código ${pay.kind}", money(pay.value)); y += 10 }
        if ((d.change.toBigDecimalOrNull()?.signum() ?: 0) != 0) { kv("Troco R$", money(d.change)); y += 10 }
        if (t("vTotTrib").isNotEmpty()) { y += 2; p.text("Tributos totais incidentes (Lei Federal 12.741/2012): R$ ${money(t("vTotTrib"))}", M + 2, y, 7f, width = CW - 4); y += 10 }
        y += 3; p.line(M, y, M + CW, y, 0f); y += 6
        val qs = 132f
        val tx = M + qs + 14; val tw = CW - qs - 14
        d.qrCode?.let { qr(p, it, M, y - 6, qs) } ?: p.text("(QR Code não presente no XML)", M + 2, y + 50, 7f, width = qs, gray = 0.35f)
        var ty = y
        fun para(s: String, size: Float = 7.5f, bold: Boolean = false) {
            for (l in wrap(if (bold) B else F, s, size, tw)) { p.text(l, tx, ty, size, bold); ty += size + 2.5f }
            ty += 2
        }
        para("Consulte pela chave de acesso em", bold = true)
        para(d.urlKey ?: "portal da SEFAZ da UF do emitente")
        para(NfeKeys.formatKey(d.key), 8f, true)
        val r = d.recipient
        para(if (r != null && r.doc.isNotEmpty()) "CONSUMIDOR - ${when (r.doc.length) { 11 -> "CPF"; 14 -> "CNPJ"; else -> "ID" }} ${doc(r.doc)}${if (r.name.isNotEmpty()) " - ${r.name}" else ""}" else "CONSUMIDOR NÃO IDENTIFICADO", bold = true)
        para(d.protocol?.let { "Protocolo de autorização: ${it.number}   Data de autorização: ${date(it.at)} ${time(it.at)}" } ?: "Sem protocolo de autorização no XML")
        if (d.extraInfo.isNotEmpty()) para(d.extraInfo.take(600), 6.5f)
    }

    /** Writes the DANFE preview PDF; returns the page count. PDFBoxResourceLoader must be initialised. */
    fun render(d: Danfe, out: OutputStream): Int = PDDocument().use { doc ->
        doc.documentInformation.title = "DANFE ${if (d.model == "65") "NFC-e" else "NF-e"} ${d.number} (visualização auxiliar)"
        doc.documentInformation.subject = DISCLAIMER
        doc.documentInformation.producer = "iloveyoupdf"
        doc.documentInformation.creator = "iloveyoupdf"
        if (d.model == "65") render65(doc, d) else render55(doc, d)
        com.kyant.pdfcore.PdfLogo.draw(doc)
        doc.save(out)
        doc.numberOfPages
    }

    fun fileName(d: Danfe) = "DANFE-${if (d.model == "65") "NFCe" else "NFe"}-${d.key}.pdf"
}
