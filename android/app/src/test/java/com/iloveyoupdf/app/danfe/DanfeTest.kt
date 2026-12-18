package com.iloveyoupdf.app.danfe

import com.iloveyoupdf.app.invoice.NfeKeys
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Mirrors web/tests/danfe.test.ts with synthetic XML (fictitious company, valid check digits; no real notes). */
class DanfeTest {
    private val cnpj = "11222333000181"

    private fun xml(model: String = "55", items: Int = 2, proc: Boolean = true, env: String = "2", version: String = "4.00", key: String? = null, nNF: Int = 1234): String {
        val k = key ?: NfeKeys.make("35", "2611", cnpj, model, 1, nNF, code = "00012345")
        val det = (1..items).joinToString("") { i ->
            "<det nItem=\"$i\"><prod><cProd>P$i</cProd><xProd>Caneta azul &amp; tinta $i</xProd><NCM>96081000</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>2.0000</qCom>" +
                "<vUnCom>1.5000000000</vUnCom><vProd>3.00</vProd></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><vBC>3.00</vBC><pICMS>18.00</pICMS><vICMS>0.54</vICMS></ICMS00></ICMS></imposto></det>"
        }
        val total = "%.2f".format(java.util.Locale.ROOT, items * 3.0)
        val nfe = "<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe versao=\"$version\" Id=\"NFe$k\"><ide><cUF>35</cUF><cNF>00012345</cNF><natOp>Venda</natOp><mod>$model</mod>" +
            "<serie>1</serie><nNF>$nNF</nNF><dhEmi>2026-11-05T10:20:30-03:00</dhEmi><tpNF>1</tpNF><tpAmb>$env</tpAmb><tpEmis>1</tpEmis></ide>" +
            "<emit><CNPJ>$cnpj</CNPJ><xNome>Papelaria Exemplo Fictícia Ltda</xNome><enderEmit><xLgr>Rua das Flores</xLgr><nro>100</nro><xBairro>Centro</xBairro><xMun>São Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit><IE>111111111111</IE></emit>" +
            "<dest><CPF>52998224725</CPF><xNome>Cliente de Teste</xNome></dest>" + det +
            "<total><ICMSTot><vBC>$total</vBC><vProd>$total</vProd><vNF>$total</vNF></ICMSTot></total><transp><modFrete>9</modFrete><vol><qVol>1</qVol><pesoB>1.500</pesoB></vol></transp>" +
            "<cobr><dup><nDup>001</nDup><dVenc>2026-12-05</dVenc><vDup>$total</vDup></dup></cobr><pag><detPag><tPag>17</tPag><vPag>$total</vPag></detPag></pag></infNFe>" +
            (if (model == "65") "<infNFeSupl><qrCode><![CDATA[https://nfce.example/qrcode?p=$k|2|2|1|ABC]]></qrCode></infNFeSupl>" else "") + "</NFe>"
        return if (!proc) "<?xml version=\"1.0\"?>$nfe" else
            "<?xml version=\"1.0\"?><nfeProc versao=\"4.00\">$nfe<protNFe><infProt><nProt>135260000000001</nProt><dhRecbto>2026-11-05T10:21:00-03:00</dhRecbto><cStat>100</cStat></infProt></protNFe></nfeProc>"
    }

    private fun ok(src: String): Danfe = when (val r = NfeXml.parse(src)) { is DanfeResult.Ok -> r.danfe; is DanfeResult.Bad -> { fail(r.error.name); throw IllegalStateException() } }
    private fun err(src: String) = (NfeXml.parse(src) as DanfeResult.Bad).error

    @Test fun `xml reader handles entities, CDATA and prefixes and refuses DOCTYPE`() {
        val n = Xml.parse("<?xml version=\"1.0\"?><a:r x=\"1 &amp; 2\"><b>caf&#233; &lt;3</b><c><![CDATA[p=1|2&x]]></c><d/></a:r>")
        assertEquals("r", n.name)
        assertEquals("1 & 2", n.attrs["x"])
        assertEquals(listOf("café <3", "p=1|2&x", ""), n.children.map { it.text.toString() })
        for (bad in listOf("<!DOCTYPE x [<!ENTITY a \"b\">]><x>&a;</x>", "<a><b></a>", "<a>", "not xml")) {
            try { Xml.parse(bad); fail(bad) } catch (_: XmlException) { }
        }
    }

    @Test fun `code 128 uses set C for the key, with the right check symbol`() {
        assertEquals(listOf(105, 12, 34, 82, 106), Code128.values("1234"))
        assertEquals(24 * 11 + 13, Code128.widths(NfeKeys.make("35", "2611", cnpj, "55", 1, 1)).sum())
        assertEquals(104, Code128.values("AB")[0])
    }

    @Test fun `reads a synthetic NF-e with protocol`() {
        val d = ok(xml())
        assertEquals("55", d.model); assertEquals("1234", d.number)
        assertEquals("Papelaria Exemplo Fictícia Ltda", d.issuer.name)
        assertEquals("Caneta azul & tinta 1", d.items[0].desc)
        assertEquals("000", d.items[0].cst)
        assertEquals("6.00", d.totals["vNF"])
        assertEquals("135260000000001", d.protocol?.number)
        assertEquals(listOf(DanfeWarning.HOMOLOG), d.warnings)
        assertEquals(listOf(DanfeWarning.NO_PROTOCOL), ok(xml(proc = false, env = "1")).warnings)
        assertTrue(ok(xml(model = "65")).qrCode!!.startsWith("https://nfce.example"))
    }

    @Test fun `rejects invalid files with a precise reason`() {
        assertEquals(DanfeError.XML, err("<<<"))
        assertEquals(DanfeError.NOT_NFE, err("<cteProc><CTe/></cteProc>"))
        assertEquals(DanfeError.VERSION, err(xml(version = "3.10")))
        val good = NfeKeys.make("35", "2611", cnpj, "55", 1, 1234, code = "00012345")
        assertEquals(DanfeError.KEY, err(xml(key = good.dropLast(1) + ((good.last() - '0' + 1) % 10))))
        assertEquals(DanfeError.KEY_MISMATCH, err(xml(key = NfeKeys.make("35", "2611", cnpj, "55", 1, 999, code = "00012345"))))
        assertEquals(DanfeError.MISSING, err(xml(items = 0)))
        assertEquals(DanfeError.MODEL, err(xml().replace("<mod>55</mod>", "<mod>57</mod>")))
    }

    @Test fun `text helpers and pagination`() {
        assertEquals("Ação – São Paulo", DanfeRenderer.safe("Ação – São Paulo"))
        assertEquals("O?", DanfeRenderer.safe("Ő😀"))
        assertEquals("1.234.567,50", DanfeRenderer.money("1234567.5"))
        assertEquals("", DanfeRenderer.money(""))
        assertEquals("05/11/2026", DanfeRenderer.date("2026-11-05T10:20:30-03:00"))
        assertEquals(listOf(listOf(0, 1), listOf(2, 3, 4), listOf(5)), DanfeRenderer.paginate(List(6) { 10f }, 25f, 30f))
    }
}
