package com.iloveyoupdf.app.invoice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.time.LocalDate
import java.util.zip.ZipInputStream

/** Synthetic documents only: made-up parts, check digits computed here. Mirrors web/tests/invoice.test.ts. */
class InvoiceTest {
    private val ref = LocalDate.of(2026, 12, 15)
    private val cnpj = "11222333000181"

    private fun ok(r: Boletos.Result) = (r as Boletos.Result.Ok).boleto

    @Test fun febrabanSampleInFirstCycle() {
        val b = ok(Boletos.parse("00190500954014481606906809350314337370000000100", LocalDate.of(2008, 1, 10)))
        assertEquals("00193373700000001000500940144816060680935031", b.barcode)
        assertEquals("Banco do Brasil", b.bankName)
        assertEquals(100L, b.valueCents)
        assertEquals(LocalDate.of(2007, 12, 31), b.dueDate)
        assertEquals("00190.50095 40144.816069 06809.350314 3 37370000000100", b.lineFormatted)
    }

    @Test fun rejectsBadDvsAndLengths() {
        val line = "00190500954014481606906809350314337370000000100"
        assertEquals(Boletos.Result.Bad(Boletos.Error.DV), Boletos.parse(line.substring(0, 9) + "4" + line.substring(10)))
        assertEquals(Boletos.Result.Bad(Boletos.Error.DV), Boletos.parse(line.substring(0, 32) + "4" + line.substring(33)))
        assertEquals(Boletos.Result.Bad(Boletos.Error.LENGTH), Boletos.parse("123"))
    }

    @Test fun factorRestartOn2025_02_22() {
        assertEquals(LocalDate.of(2000, 7, 3), Boletos.dueDate(1000, LocalDate.of(2001, 1, 1)))
        assertEquals(LocalDate.of(2025, 2, 21), Boletos.dueDate(9999, LocalDate.of(2025, 1, 1)))
        assertEquals(1000, Boletos.factorOf(LocalDate.of(2025, 2, 22)))
        assertEquals(9999, Boletos.factorOf(LocalDate.of(2025, 2, 21)))
        assertEquals(LocalDate.of(2025, 2, 22), Boletos.dueDate(1000, ref))
        assertEquals(LocalDate.of(2026, 12, 15), Boletos.dueDate(1661, ref))
        assertEquals(LocalDate.of(2024, 8, 6), Boletos.dueDate(9800, ref))
        assertEquals(LocalDate.of(2049, 3, 28), Boletos.dueDate(9800, LocalDate.of(2049, 6, 1)))
        assertNull(Boletos.dueDate(0))
    }

    @Test fun barcodeAndLineRoundTrip() {
        val code = Boletos.makeBank("341", Boletos.factorOf(LocalDate.of(2026, 12, 20))!!, 123456, "1090000012345678901234567")
        val line = Boletos.bankLineFromBarcode(code)
        assertEquals(code, Boletos.bankBarcodeFromLine(line))
        assertEquals(LocalDate.of(2026, 12, 20), ok(Boletos.parse(line, ref)).dueDate)
    }

    @Test fun collectionBoletos() {
        val c6 = Boletos.makeCollection("3", '6', 15790, "00010001234567890123456789")
        val b = ok(Boletos.parse(Boletos.collectionLineFromBarcode(c6)))
        assertEquals(c6, b.barcode); assertEquals(15790L, b.valueCents); assertEquals("Energia elétrica e gás", b.segmentName)
        assertTrue(Boletos.parse(Boletos.collectionLineFromBarcode(Boletos.makeCollection("2", '8', 4210, "7"))) is Boletos.Result.Ok)
        assertNull(ok(Boletos.parse(Boletos.makeCollection("5", '7', 300, "9"))).valueCents)
        val line = Boletos.collectionLineFromBarcode(Boletos.makeCollection("4", '6', 100, "1"))
        val bad = line.substring(0, 11) + ((line[11] - '0' + 1) % 10) + line.substring(12)
        assertEquals(Boletos.Result.Bad(Boletos.Error.DV), Boletos.parse(bad))
    }

    @Test fun nfeKey() {
        val key = NfeKeys.make("35", "2611", cnpj, "55", 1, 4321, code = "87654321")
        val k = (NfeKeys.parse(NfeKeys.formatKey(key)) as NfeKeys.Result.Ok).key
        assertEquals("SP", k.uf); assertEquals("2026-11", k.yearMonth); assertEquals(cnpj, k.issuerDoc)
        assertEquals("1", k.series); assertEquals("4321", k.number)
        assertEquals(NfeKeys.Result.Bad(Boletos.Error.DV), NfeKeys.parse(key.substring(0, 43) + ((key[43] - '0' + 1) % 10)))
        assertTrue(NfeKeys.cnpjValid("12.ABC.345/01DE-35"))
        val alpha = NfeKeys.make("33", "2612", "12ABC34501DE35", "65", 2, 9)
        assertEquals("12ABC34501DE35", (NfeKeys.parse(alpha) as NfeKeys.Result.Ok).key.issuerDoc)
        assertTrue(NfeKeys.cpfValid("529.982.247-25")); assertFalse(NfeKeys.cpfValid("529.982.247-24"))
    }

    @Test fun nfceQr() {
        val key = NfeKeys.make("41", "2612", cnpj, "65", 3, 777)
        assertEquals("2", NfeKeys.parseQr("https://x.gov.br/nfce/qrcode?p=$key|2|1|1|ABC")!!.version)
        val off = NfeKeys.parseQr("http://x.gov.br/nfce?p=$key|2|1|14|58.90|6a6b|1|HASH")!!
        assertEquals("14", off.issueDay); assertEquals(5890L, off.totalCents)
        val hex = "2026-12-14T10:00:00-03:00".toByteArray().joinToString("") { "%02x".format(it) }
        val v1 = NfeKeys.parseQr("https://n.x.gov.br/c?chNFe=$key&nVersao=100&tpAmb=1&cDest=52998224725&dhEmi=$hex&vNF=12.50")!!
        assertEquals("2026-12-14", v1.issueDate); assertEquals(1250L, v1.totalCents); assertEquals("52998224725", v1.recipientDoc)
        assertNull(NfeKeys.parseQr("https://x/?p=${key.dropLast(1)}0|2|1".takeIf { key.last() != '0' } ?: "https://x/?p=${key.dropLast(1)}1|2|1"))
    }

    private val nfeKey = NfeKeys.make("35", "2612", cnpj, "55", 1, 1234)
    private val danfe = """
        RECEBEMOS DE EMPRESA EXEMPLO DE TESTES LTDA OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO
        NF-e Nº 000.001.234 Série 001
        EMPRESA EXEMPLO DE TESTES LTDA
        CHAVE DE ACESSO
        ${NfeKeys.formatKey(nfeKey)}
        CNPJ 11.222.333/0001-81
        DESTINATÁRIO / REMETENTE
        CLIENTE FICTÍCIO 529.982.247-25 10/12/2026
        DATA DA EMISSÃO 10/12/2026
        VALOR TOTAL DA NOTA
        1.234,56
    """.trimIndent()

    @Test fun danfeTextRules() {
        val t = InvoiceReader.parseDanfeText(danfe, cnpj)
        assertEquals("EMPRESA EXEMPLO DE TESTES LTDA", t.issuer)
        assertEquals("52998224725", t.recipientDoc)
        assertEquals(123456L, t.totalCents)
        assertEquals("2026-12-10", t.issueDate)
        assertEquals("1234", t.number)
        val row = InvoiceReader.rows(Evidence(emptyList(), danfe), "nota.pdf", ref).single()
        assertEquals("nfe", row.docType)
        assertEquals(Cell("1234.56", Source.TEXT, Confidence.MEDIUM), row.cells[Column.TOTAL])
        assertEquals(Confidence.HIGH, row.cells[Column.DATE]!!.confidence)
        val nfce = "MERCADINHO FICTÍCIO LTDA\nCNPJ: 11.222.333/0001-81\nValor a pagar R$ 45,90\nCONSUMIDOR CPF: 529.982.247-25"
        val n = InvoiceReader.parseDanfeText(nfce, cnpj)
        assertEquals("MERCADINHO FICTÍCIO LTDA", n.issuer); assertEquals(4590L, n.totalCents); assertEquals("52998224725", n.recipientDoc)
    }

    @Test fun boletoInTextGivesOneRow() {
        val code = Boletos.makeBank("033", Boletos.factorOf(LocalDate.of(2027, 1, 5))!!, 25000, "9123456700000012345670101")
        val l = Boletos.bankLineFromBarcode(code)
        val text = "Santander | ${l.substring(0, 5)}.${l.substring(5, 10)} ${l.substring(10, 15)}.${l.substring(15, 21)} ${l.substring(21, 26)}.${l.substring(26, 32)} ${l[32]} ${l.substring(33)}\nVencimento 05/01/2027"
        val rows = InvoiceReader.rows(Evidence(emptyList(), text), "b.pdf", ref)
        assertEquals(1, rows.size)
        assertEquals(Cell("2027-01-05", Source.TEXT, Confidence.HIGH), rows[0].cells[Column.DUE_DATE])
        assertEquals("250.00", rows[0].cells[Column.TOTAL]!!.value)
    }

    @Test fun ocrTextWithoutCodesIsLow() {
        val r = InvoiceReader.rows(Evidence(emptyList(), "VALOR TOTAL DA NOTA 10,00", ocr = true), "foto.jpg", ref).single()
        assertFalse(r.valid)
        assertEquals(Cell("10.00", Source.OCR, Confidence.LOW), r.cells[Column.TOTAL])
    }

    @Test fun typedCodes() {
        assertTrue(InvoiceReader.typed("00190500954014481606906809350314337370000000100", "x", ref) is InvoiceReader.Typed.Row)
        assertEquals(InvoiceReader.Typed.Bad(Boletos.Error.DV), InvoiceReader.typed("00190500954014481606906809350314337370000000101", "x", ref))
        assertEquals(InvoiceReader.Typed.Bad(Boletos.Error.LENGTH), InvoiceReader.typed("12", "x", ref))
    }

    @Test fun csvAndXlsx() {
        val rows = InvoiceReader.rows(Evidence(emptyList(), danfe), "nota;1.pdf", ref)
        val sheet = InvoiceReader.sheet(rows, Column.entries.map { it.name } + "ORIGIN") { if (it) "Válido" else "Conferir" }
        assertEquals(1234.56, sheet.rows[0][Column.TOTAL.ordinal])
        assertEquals("10/12/2026", sheet.rows[0][Column.DATE.ordinal])
        assertEquals("﻿a;b;c\r\n\"x;y\";1234,5;\"=SUM(A1)\"\r\n", InvoiceExport.csv(Sheet(listOf("a", "b", "c"), listOf(listOf("x;y", 1234.5, "=SUM(A1)")))))
        val names = mutableListOf<String>(); var xml = ""
        ZipInputStream(ByteArrayInputStream(InvoiceExport.xlsx(sheet))).use { z ->
            while (true) { val e = z.nextEntry ?: break; names += e.name; val body = z.readBytes().toString(Charsets.UTF_8); if (e.name.endsWith("sheet1.xml")) xml = body }
        }
        assertEquals(listOf("[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"), names)
        assertTrue(xml.contains("<v>1234.56</v>")); assertTrue(xml.contains("nota;1.pdf")); assertTrue(xml.contains("EMPRESA EXEMPLO"))
        assertEquals("AA", InvoiceExport.colName(26))
    }
}
