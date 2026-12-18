package com.iloveyoupdf.app.danfe

import com.iloveyoupdf.app.invoice.NfeKeys

/** NF-e (55) / NFC-e (65) XML 4.00 → model for the DANFE preview. Mirror of web/src/lib/danfe/nfe-xml.ts. */
enum class DanfeError { XML, NOT_NFE, VERSION, MODEL, KEY, KEY_MISMATCH, MISSING }
enum class DanfeWarning { NO_PROTOCOL, HOMOLOG, NOT_AUTHORIZED, CONTINGENCY }

data class Party(val doc: String, val name: String, val ie: String, val street: String, val district: String, val city: String, val uf: String, val cep: String, val phone: String)
data class Item(
    val n: String, val code: String, val desc: String, val ncm: String, val cst: String, val cfop: String, val unit: String,
    val qty: String, val unitPrice: String, val total: String, val bcIcms: String, val vIcms: String, val pIcms: String, val vIpi: String, val pIpi: String,
)
data class Volume(val qty: String, val kind: String, val brand: String, val numbering: String, val net: String, val gross: String)
data class Transport(val mode: String, val doc: String, val name: String, val ie: String, val address: String, val city: String, val uf: String,
                     val plate: String, val plateUf: String, val rntc: String, val volumes: List<Volume>)
data class Bill(val number: String, val due: String, val value: String)
data class Payment(val kind: String, val value: String)
data class Protocol(val number: String, val at: String, val status: String)

data class Danfe(
    val key: String, val model: String, val series: String, val number: String, val natOp: String, val direction: String,
    val issuedAt: String, val exitAt: String, val env: String, val emissionType: String,
    val issuer: Party, val issuerIest: String, val recipient: Party?, val items: List<Item>, val totals: Map<String, String>,
    val transport: Transport, val bills: List<Bill>, val invoiceNet: String?, val invoiceNumber: String?,
    val payments: List<Payment>, val change: String, val fiscoInfo: String, val extraInfo: String,
    val protocol: Protocol?, val qrCode: String?, val urlKey: String?, val warnings: List<DanfeWarning>,
)

sealed interface DanfeResult { data class Ok(val danfe: Danfe) : DanfeResult; data class Bad(val error: DanfeError) : DanfeResult }

object NfeXml {
    val TOTALS = listOf("vBC", "vICMS", "vBCST", "vST", "vProd", "vFrete", "vSeg", "vDesc", "vOutro", "vIPI", "vNF", "vTotTrib", "vPIS", "vCOFINS", "vFCP", "vICMSDeson")

    private fun party(n: XNode?, addr: String): Party? {
        n ?: return null
        val e = n.child(addr)
        val t = { p: String -> e?.txt(p) ?: "" }
        return Party(n.txt("CNPJ").ifEmpty { n.txt("CPF") }.ifEmpty { n.txt("idEstrangeiro") }, n.txt("xNome"), n.txt("IE"),
            listOf(t("xLgr"), t("nro"), t("xCpl")).filter { it.isNotEmpty() }.joinToString(", "), t("xBairro"), t("xMun"), t("UF"), t("CEP"), t("fone"))
    }

    private fun item(det: XNode): Item {
        val p = det.child("prod")
        val imp = det.child("imposto")
        val icms = imp?.child("ICMS")?.children?.firstOrNull()
        val ipi = imp?.child("IPI/IPITrib")
        val pt = { k: String -> p?.txt(k) ?: "" }
        val ic = { k: String -> icms?.txt(k) ?: "" }
        return Item(det.attrs["nItem"] ?: "", pt("cProd"), pt("xProd"), pt("NCM"),
            if (icms != null) ic("orig") + ic("CST").ifEmpty { ic("CSOSN") } else "", pt("CFOP"), pt("uCom"), pt("qCom"), pt("vUnCom"), pt("vProd"),
            ic("vBC"), ic("vICMS"), ic("pICMS"), ipi?.txt("vIPI") ?: "", ipi?.txt("pIPI") ?: "")
    }

    fun parse(src: String): DanfeResult {
        val root = try { Xml.parse(src) } catch (e: XmlException) { return DanfeResult.Bad(DanfeError.XML) }
        val nfe = when (root.name) { "NFe" -> root; "nfeProc" -> root.child("NFe"); else -> null }
        val inf = nfe?.child("infNFe") ?: return DanfeResult.Bad(DanfeError.NOT_NFE)
        if (inf.attrs["versao"] != "4.00") return DanfeResult.Bad(DanfeError.VERSION)
        val ide = inf.child("ide")
        val model = ide?.txt("mod") ?: ""
        if (model != "55" && model != "65") return DanfeResult.Bad(DanfeError.MODEL)
        val k = (NfeKeys.parse((inf.attrs["Id"] ?: "").removePrefix("NFe")) as? NfeKeys.Result.Ok)?.key ?: return DanfeResult.Bad(DanfeError.KEY)
        val emit = inf.child("emit")
        val emitDoc = emit?.txt("CNPJ").orEmpty().ifEmpty { emit?.txt("CPF").orEmpty() }
        val ideT = { p: String -> ide?.txt(p) ?: "" }
        val num = { s: String -> s.toLongOrNull()?.toString() ?: s }
        val tpEmis = k.key[34].toString()
        if (k.key.substring(0, 2) != ideT("cUF") || k.model != model || k.series != num(ideT("serie")) || k.number != num(ideT("nNF")) ||
            k.issuerDoc != emitDoc || tpEmis != ideT("tpEmis") || (ideT("cNF").isNotEmpty() && k.key.substring(35, 43) != ideT("cNF").padStart(8, '0'))) {
            return DanfeResult.Bad(DanfeError.KEY_MISMATCH)
        }
        val dets = inf.all("det")
        val issuer = party(emit, "enderEmit")
        val tot = inf.child("total/ICMSTot")
        if (issuer == null || issuer.name.isEmpty() || dets.isEmpty() || tot == null) return DanfeResult.Bad(DanfeError.MISSING)
        val tr = inf.child("transp")
        val ta = tr?.child("transporta")
        val vei = tr?.child("veicTransp")
        val prot = if (root.name == "nfeProc") root.find("infProt") else null
        val env = ideT("tpAmb").ifEmpty { "1" }
        val warnings = buildList {
            if (prot == null) add(DanfeWarning.NO_PROTOCOL) else if (prot.txt("cStat") !in setOf("100", "150")) add(DanfeWarning.NOT_AUTHORIZED)
            if (env == "2") add(DanfeWarning.HOMOLOG)
            if (tpEmis != "1") add(DanfeWarning.CONTINGENCY)
        }
        val fat = inf.child("cobr/fat")
        val supl = nfe.child("infNFeSupl")
        val pag = inf.child("pag")
        val t = { n: XNode?, p: String -> n?.txt(p) ?: "" }
        return DanfeResult.Ok(Danfe(
            key = k.key, model = model, series = ideT("serie"), number = ideT("nNF"), natOp = ideT("natOp"), direction = if (ideT("tpNF") == "0") "0" else "1",
            issuedAt = ideT("dhEmi").ifEmpty { ideT("dEmi") }, exitAt = ideT("dhSaiEnt"), env = env, emissionType = tpEmis,
            issuer = issuer, issuerIest = t(emit, "IEST"), recipient = party(inf.child("dest"), "enderDest"), items = dets.map(::item),
            totals = TOTALS.associateWith { tot.txt(it) },
            transport = Transport(t(tr, "modFrete"), t(ta, "CNPJ").ifEmpty { t(ta, "CPF") }, t(ta, "xNome"), t(ta, "IE"), t(ta, "xEnder"), t(ta, "xMun"), t(ta, "UF"),
                t(vei, "placa"), t(vei, "UF"), t(vei, "RNTC"),
                tr?.all("vol").orEmpty().map { Volume(it.txt("qVol"), it.txt("esp"), it.txt("marca"), it.txt("nVol"), it.txt("pesoL"), it.txt("pesoB")) }),
            bills = inf.child("cobr")?.all("dup").orEmpty().map { Bill(it.txt("nDup"), it.txt("dVenc"), it.txt("vDup")) },
            invoiceNet = fat?.txt("vLiq"), invoiceNumber = fat?.txt("nFat"),
            payments = pag?.all("detPag").orEmpty().map { Payment(it.txt("tPag"), it.txt("vPag")) }, change = t(pag, "vTroco"),
            fiscoInfo = inf.txt("infAdic/infAdFisco"), extraInfo = inf.txt("infAdic/infCpl"),
            protocol = prot?.let { Protocol(it.txt("nProt"), it.txt("dhRecbto"), it.txt("cStat")) },
            qrCode = supl?.txt("qrCode")?.ifEmpty { null }, urlKey = supl?.txt("urlChave")?.ifEmpty { null }, warnings = warnings,
        ))
    }

    val PAYMENT = mapOf(
        "01" to "Dinheiro", "02" to "Cheque", "03" to "Cartão de crédito", "04" to "Cartão de débito", "05" to "Crédito loja", "10" to "Vale alimentação",
        "11" to "Vale refeição", "12" to "Vale presente", "13" to "Vale combustível", "15" to "Boleto bancário", "16" to "Depósito bancário", "17" to "PIX",
        "18" to "Transferência / carteira digital", "19" to "Fidelidade / cashback", "20" to "PIX estático", "21" to "Crédito em loja",
        "22" to "Pagamento eletrônico não informado", "90" to "Sem pagamento", "99" to "Outros",
    )
    val FREIGHT = mapOf("0" to "0 - Emitente (CIF)", "1" to "1 - Destinatário (FOB)", "2" to "2 - Terceiros", "3" to "3 - Próprio remetente", "4" to "4 - Próprio destinatário", "9" to "9 - Sem frete")
}
