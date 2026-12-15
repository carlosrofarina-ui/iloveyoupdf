package com.iloveyoupdf.app.invoice


/**
 * Boletos (FEBRABAN) and NF-e/NFC-e keys: same rules as the site's web/src/lib/invoice
 * (boleto.ts, nfe.ts). Pure Kotlin, deterministic, no network.
 */
/** Calendar days as epoch days (minSdk 23: no java.time without desugaring). */
object Days {
    /** Days since 1970-01-01 (proleptic Gregorian, H. Hinnant's days_from_civil). */
    fun of(y: Int, m: Int, d: Int): Long {
        val yy = if (m <= 2) y - 1 else y
        val era = yy / 400
        val yoe = yy - era * 400
        val doy = (153 * (m + (if (m > 2) -3 else 9)) + 2) / 5 + d - 1
        val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146097L + doe - 719468
    }
    fun iso(days: Long): String {
        val z = days + 719468
        val era = z / 146097L
        val doe = z - era * 146097
        val yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365
        val doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        val mp = (5 * doy + 2) / 153
        val d = doy - (153 * mp + 2) / 5 + 1
        val m = if (mp < 10) mp + 3 else mp - 9
        val y = yoe + era * 400 + if (m <= 2) 1 else 0
        return "%04d-%02d-%02d".format(y, m, d)
    }
    fun today(): Long = System.currentTimeMillis() / 86_400_000L
}

object Boletos {
    fun digits(s: String) = s.filter { it in '0'..'9' }

    fun mod10(d: String): Int {
        var sum = 0; var w = 2
        for (i in d.indices.reversed()) {
            var p = (d[i] - '0') * w
            if (p > 9) p = p / 10 + p % 10
            sum += p; w = if (w == 2) 1 else 2
        }
        return (10 - sum % 10) % 10
    }

    fun sum11(d: String): Int {
        var sum = 0; var w = 2
        for (i in d.indices.reversed()) { sum += (d[i] - '0') * w; w = if (w == 9) 2 else w + 1 }
        return sum
    }

    fun mod11Bank(d: String): Int { val dv = 11 - sum11(d) % 11; return if (dv == 0 || dv == 10 || dv == 11) 1 else dv }
    fun mod11Collection(d: String): Int { val r = sum11(d) % 11; return if (r == 0 || r == 1) 0 else 11 - r }

    private val BASE_1997 = Days.of(1997, 10, 7)
    /** After fator 9999 (21/02/2025) the count restarts at 1000 on 22/02/2025. */
    val RESTART = Days.of(2025, 2, 22)

    /** Due date (YYYY-MM-DD). Each fator maps to two dates 9000 days apart; the one closer to [ref] (epoch day) wins. */
    fun dueDate(factor: Int, ref: Long = Days.today()): String? {
        if (factor !in 1000..9999) return null
        val old = BASE_1997 + factor
        val fresh = RESTART + factor - 1000
        return Days.iso(if (Math.abs(fresh - ref) <= Math.abs(old - ref)) fresh else old)
    }

    /** Fator for a date given as epoch day. */
    fun factorOf(day: Long): Int? {
        val f = (if (day >= RESTART) 1000 + (day - RESTART) else day - BASE_1997).toInt()
        return f.takeIf { it in 1000..9999 }
    }

    val BANKS = mapOf(
        "001" to "Banco do Brasil", "003" to "Banco da Amazônia", "004" to "Banco do Nordeste", "021" to "Banestes", "033" to "Santander",
        "037" to "Banpará", "041" to "Banrisul", "047" to "Banese", "070" to "BRB", "077" to "Banco Inter", "085" to "Ailos", "097" to "Credisis",
        "104" to "Caixa Econômica Federal", "133" to "Cresol", "136" to "Unicred", "197" to "Stone", "208" to "BTG Pactual", "212" to "Banco Original",
        "237" to "Bradesco", "246" to "ABC Brasil", "260" to "Nu Pagamentos", "290" to "PagBank", "323" to "Mercado Pago", "336" to "C6 Bank",
        "341" to "Itaú Unibanco", "380" to "PicPay", "389" to "Banco Mercantil", "403" to "Cora", "422" to "Safra", "623" to "Banco Pan",
        "633" to "Rendimento", "637" to "Sofisa", "655" to "Banco Votorantim", "707" to "Daycoval", "741" to "Banco Ribeirão Preto",
        "745" to "Citibank", "748" to "Sicredi", "756" to "Sicoob",
    )
    val SEGMENTS = mapOf(
        "1" to "Prefeituras", "2" to "Saneamento", "3" to "Energia elétrica e gás", "4" to "Telecomunicações",
        "5" to "Órgãos governamentais", "6" to "Carnês e assemelhados", "7" to "Multas de trânsito", "9" to "Uso exclusivo do banco",
    )

    data class Boleto(
        val bank: Boolean, val barcode: String, val line: String, val lineFormatted: String,
        val bankCode: String? = null, val bankName: String? = null, val segmentName: String? = null,
        val valueCents: Long? = null, val factor: Int? = null, val dueDate: String? = null,
    )

    enum class Error { LENGTH, DV, FORMAT }
    sealed interface Result { data class Ok(val boleto: Boleto) : Result; data class Bad(val error: Error) : Result }

    private fun bankBarcodeValid(c: String) = c.length == 44 && c[0] != '8' && (c[4] - '0') == mod11Bank(c.substring(0, 4) + c.substring(5))

    fun bankLineFromBarcode(c: String): String {
        val free = c.substring(19)
        val f1 = c.substring(0, 4) + free.substring(0, 5); val f2 = free.substring(5, 15); val f3 = free.substring(15, 25)
        return f1 + mod10(f1) + f2 + mod10(f2) + f3 + mod10(f3) + c[4] + c.substring(5, 19)
    }

    fun bankBarcodeFromLine(l: String) = l.substring(0, 4) + l[32] + l.substring(33, 47) + l.substring(4, 9) + l.substring(10, 20) + l.substring(21, 31)

    private fun bank(c: String, ref: Long): Boleto {
        val line = bankLineFromBarcode(c)
        val factor = c.substring(5, 9).toInt()
        val code = c.substring(0, 3)
        return Boleto(true, c, line,
            "${line.substring(0, 5)}.${line.substring(5, 10)} ${line.substring(10, 15)}.${line.substring(15, 21)} ${line.substring(21, 26)}.${line.substring(26, 32)} ${line[32]} ${line.substring(33)}",
            code, BANKS[code], null, c.substring(9, 19).toLong(), factor, if (factor == 0) null else dueDate(factor, ref))
    }

    private fun collectionDv(id: Char): ((String) -> Int)? = when (id) { '6', '7' -> ::mod10; '8', '9' -> ::mod11Collection; else -> null }

    private fun collectionBarcodeValid(c: String): Boolean {
        val dv = collectionDv(c[2]) ?: return false
        return c.length == 44 && c[0] == '8' && (c[3] - '0') == dv(c.substring(0, 3) + c.substring(4))
    }

    fun collectionLineFromBarcode(c: String): String {
        val dv = collectionDv(c[2])!!
        return (0 until 4).joinToString("") { i -> val b = c.substring(i * 11, i * 11 + 11); b + dv(b) }
    }

    private fun collection(c: String): Boleto {
        val line = collectionLineFromBarcode(c)
        val real = c[2] == '6' || c[2] == '8'
        return Boleto(false, c, line, (0 until 4).joinToString(" ") { i -> "${line.substring(i * 12, i * 12 + 11)}-${line[i * 12 + 11]}" },
            segmentName = SEGMENTS[c[1].toString()], valueCents = if (real) c.substring(4, 15).toLong() else null)
    }

    fun parse(input: String, ref: Long = Days.today()): Result {
        val d = digits(input)
        return when (d.length) {
            44 -> if (d[0] == '8') {
                if (collectionBarcodeValid(d)) Result.Ok(collection(d)) else Result.Bad(if (collectionDv(d[2]) != null) Error.DV else Error.FORMAT)
            } else if (bankBarcodeValid(d)) Result.Ok(bank(d, ref)) else Result.Bad(Error.DV)
            47 -> {
                if (d[0] == '8') return Result.Bad(Error.FORMAT)
                val ok = (d[9] - '0') == mod10(d.substring(0, 9)) && (d[20] - '0') == mod10(d.substring(10, 20)) && (d[31] - '0') == mod10(d.substring(21, 31))
                val code = bankBarcodeFromLine(d)
                if (ok && bankBarcodeValid(code)) Result.Ok(bank(code, ref)) else Result.Bad(Error.DV)
            }
            48 -> {
                if (d[0] != '8') return Result.Bad(Error.FORMAT)
                val dv = collectionDv(d[2]) ?: return Result.Bad(Error.FORMAT)
                for (i in 0 until 4) if ((d[i * 12 + 11] - '0') != dv(d.substring(i * 12, i * 12 + 11))) return Result.Bad(Error.DV)
                val code = (0 until 4).joinToString("") { d.substring(it * 12, it * 12 + 11) }
                if (collectionBarcodeValid(code)) Result.Ok(collection(code)) else Result.Bad(Error.DV)
            }
            else -> Result.Bad(Error.LENGTH)
        }
    }

    /** A valid bank barcode from its parts (tests/examples). */
    fun makeBank(bank: String, factor: Int, valueCents: Long, free: String): String {
        val body = bank.padStart(3, '0') + "9" + factor.toString().padStart(4, '0') + valueCents.toString().padStart(10, '0') + free.padStart(25, '0')
        return body.substring(0, 4) + mod11Bank(body) + body.substring(4)
    }

    fun makeCollection(segment: String, id: Char, valueCents: Long, rest: String): String {
        val body = "8" + segment + id + valueCents.toString().padStart(11, '0') + rest.padStart(29, '0').take(29)
        return body.substring(0, 3) + collectionDv(id)!!(body) + body.substring(3)
    }
}

object NfeKeys {
    val UF = mapOf(
        "11" to "RO", "12" to "AC", "13" to "AM", "14" to "RR", "15" to "PA", "16" to "AP", "17" to "TO", "21" to "MA", "22" to "PI", "23" to "CE",
        "24" to "RN", "25" to "PB", "26" to "PE", "27" to "AL", "28" to "SE", "29" to "BA", "31" to "MG", "32" to "ES", "33" to "RJ", "35" to "SP",
        "41" to "PR", "42" to "SC", "43" to "RS", "50" to "MS", "51" to "MT", "52" to "GO", "53" to "DF",
    )

    /** Digits as themselves, letters (alphanumeric CNPJ) as ASCII − 48. */
    private fun v(c: Char) = c.code - 48

    fun keyDv(first43: String): Int {
        var sum = 0; var w = 2
        for (i in first43.indices.reversed()) { sum += v(first43[i]) * w; w = if (w == 9) 2 else w + 1 }
        val r = sum % 11
        return if (r < 2) 0 else 11 - r
    }

    fun cnpjValid(raw: String): Boolean {
        val c = raw.uppercase().filter { it.isLetterOrDigit() }
        if (!Regex("^[0-9A-Z]{12}\\d{2}$").matches(c) || Regex("^(\\d)\\1{13}$").matches(c)) return false
        fun dv(s: String, start: Int): Int {
            var sum = 0; var w = start
            for (ch in s) { sum += v(ch) * w; w = if (w == 2) 9 else w - 1 }
            val r = sum % 11
            return if (r < 2) 0 else 11 - r
        }
        val d1 = dv(c.substring(0, 12), 5); val d2 = dv(c.substring(0, 12) + d1, 6)
        return c.endsWith("$d1$d2")
    }

    fun cpfValid(raw: String): Boolean {
        val c = Boletos.digits(raw)
        if (c.length != 11 || c.all { it == c[0] }) return false
        fun dv(n: Int): Int { var s = 0; for (i in 0 until n) s += (c[i] - '0') * (n + 1 - i); val r = s * 10 % 11; return if (r == 10) 0 else r }
        return dv(9) == c[9] - '0' && dv(10) == c[10] - '0'
    }

    fun formatDoc(c: String) = when (c.length) {
        11 -> "${c.substring(0, 3)}.${c.substring(3, 6)}.${c.substring(6, 9)}-${c.substring(9)}"
        14 -> "${c.substring(0, 2)}.${c.substring(2, 5)}.${c.substring(5, 8)}/${c.substring(8, 12)}-${c.substring(12)}"
        else -> c
    }
    fun formatKey(k: String) = k.chunked(4).joinToString(" ")

    data class Key(
        val key: String, val uf: String, val yearMonth: String, val issuerDoc: String, val issuerIsCpf: Boolean,
        val model: String, val series: String, val number: String,
    )

    sealed interface Result { data class Ok(val key: Key) : Result; data class Bad(val error: Boletos.Error) : Result }

    fun clean(s: String) = s.uppercase().removePrefix("NFE").filter { it in '0'..'9' || it in 'A'..'Z' }

    fun parse(input: String): Result {
        val k = clean(input)
        if (k.length != 44) return Result.Bad(Boletos.Error.LENGTH)
        if (!Regex("^\\d{6}[0-9A-Z]{12}\\d{26}$").matches(k)) return Result.Bad(Boletos.Error.FORMAT)
        if (keyDv(k.substring(0, 43)) != k[43] - '0') return Result.Bad(Boletos.Error.DV)
        val mm = k.substring(4, 6).toInt()
        val uf = UF[k.substring(0, 2)]
        if (uf == null || mm !in 1..12) return Result.Bad(Boletos.Error.FORMAT)
        val doc = k.substring(6, 20)
        val isCpf = doc.startsWith("000") && !cnpjValid(doc) && cpfValid(doc.substring(3))
        return Result.Ok(Key(k, uf, "20${k.substring(2, 4)}-${k.substring(4, 6)}", if (isCpf) doc.substring(3) else doc, isCpf,
            k.substring(20, 22), k.substring(22, 25).toInt().toString(), k.substring(25, 34).toInt().toString()))
    }

    fun make(uf: String, yymm: String, cnpj: String, model: String, series: Int, number: Int, tpEmis: String = "1", code: String = "12345678"): String {
        val root = uf + yymm + cnpj + model + series.toString().padStart(3, '0') + number.toString().padStart(9, '0') + tpEmis + code.padStart(8, '0')
        return root + keyDv(root)
    }

    data class Qr(val key: String, val version: String?, val environment: String?, val issueDate: String? = null, val issueDay: String? = null,
                  val totalCents: Long? = null, val recipientDoc: String? = null)

    private fun cents(s: String) = s.replace(',', '.').toBigDecimalOrNull()?.movePointRight(2)?.setScale(0, java.math.RoundingMode.HALF_UP)?.toLong()

    private fun query(s: String): Map<String, String> = s.substringAfter('?').split('&').mapNotNull {
        val i = it.indexOf('='); if (i <= 0) null else it.substring(0, i) to java.net.URLDecoder.decode(it.substring(i + 1), "UTF-8")
    }.toMap()

    /** NFC-e QR: v1 (chNFe=…), v2/v3 (p=chave|versão|ambiente|…; offline also day and total). */
    fun parseQr(raw: String): Qr? {
        val text = raw.trim()
        val q = if (text.contains('=')) query(text) else emptyMap()
        q["chNFe"]?.let { ch ->
            val k = (parse(ch) as? Result.Ok)?.key ?: return null
            val dh = q["dhEmi"]?.let { h -> if (h.length % 2 == 0 && h.all { it.isLetterOrDigit() }) runCatching { h.chunked(2).map { it.toInt(16).toChar() }.joinToString("") }.getOrNull() else h }
            return Qr(k.key, q["nVersao"], q["tpAmb"], dh?.takeIf { Regex("^\\d{4}-\\d{2}-\\d{2}").containsMatchIn(it) }?.take(10),
                totalCents = q["vNF"]?.let(::cents), recipientDoc = q["cDest"]?.takeIf { it.isNotBlank() })
        }
        val p = q["p"] ?: text.takeIf { it.contains('|') } ?: return null
        val parts = p.split('|')
        val k = (parse(parts[0]) as? Result.Ok)?.key ?: return null
        var out = Qr(k.key, parts.getOrNull(1), parts.getOrNull(2))
        if (parts.size >= 7 && Regex("^\\d{1,2}$").matches(parts[3])) {
            out = out.copy(issueDay = parts[3].padStart(2, '0'), totalCents = cents(parts[4]),
                recipientDoc = parts.getOrNull(6)?.takeIf { parts[1] == "3" && Regex("^\\d{11}$|^\\d{14}$").matches(it) })
        }
        return out
    }
}
