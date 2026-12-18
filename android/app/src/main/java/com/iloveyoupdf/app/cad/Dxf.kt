package com.iloveyoupdf.app.cad

import kotlin.math.*

internal data class Pt(val x: Double, val y: Double)
internal data class Shape(
    val layer: String, val color: Int, val dash: String, val points: List<Pt>,
    val fill: Boolean, val text: String?, val height: Double, val angle: Double,
)
internal data class Drawing(val shapes: List<Shape>, val ignored: Set<String>)

private class Entity(val type: String) {
    val data = mutableListOf<Pair<Int, String>>()
    fun get(code: Int, default: String = "") = data.firstOrNull { it.first == code }?.second ?: default
    fun n(code: Int, default: Double = 0.0) = get(code, default.toString()).toDouble().also { require(it.isFinite()) }
    fun point(code: Int = 10) = Pt(n(code), n(code + 10))
}

private fun aci(i: Int): Int {
    if (i !in 1..255) return 0
    if (i < 10) return listOf(0, 0xff0000, 0xffff00, 0x00ff00, 0xffff, 255, 0xff00ff, 0, 0x808080, 0xc0c0c0)[i]
    if (i >= 250) return listOf(51, 80, 105, 130, 190, 255)[i - 250] * 0x10101
    val hue = (i / 10 - 1) / 4.0
    val value = listOf(255, 165, 127, 76, 38)[i % 10 / 2]
    fun channel(n: Int): Int {
        val k = (n + hue) % 6
        return (value * (1 - (if (i % 2 == 1) 0.5 else 1.0) * min(k, 4 - k).coerceIn(0.0, 1.0))).toInt()
    }
    return channel(5) * 65536 + channel(3) * 256 + channel(1)
}

private val palette = (1..255).map(::aci)
internal fun nearestAci(rgb: Int): Int {
    var best = Int.MAX_VALUE
    var index = 7
    for ((i,v) in palette.withIndex()) {
        val r = (rgb shr 16) - (v shr 16)
        val g = (rgb shr 8 and 255) - (v shr 8 and 255)
        val b = (rgb and 255) - (v and 255)
        val distance = r*r + g*g + b*b
        if (distance < best) { best = distance; index = i+1 }
    }
    return index
}

private fun vertices(e: Entity, closed: Boolean): List<Pt> {
    val points = mutableListOf<Pt>()
    val bulges = mutableMapOf<Int, Double>()
    for ((code, value) in e.data) when (code) {
        10 -> points.add(Pt(value.toDouble(), 0.0))
        20 -> if (points.isNotEmpty()) points[points.lastIndex] = points.last().copy(y = value.toDouble())
        42 -> bulges[points.lastIndex] = value.toDouble()
    }
    if (closed && points.isNotEmpty()) points.add(points.first())
    if (bulges.isEmpty()) return points
    val result = mutableListOf<Pt>()
    for ((i, p) in points.withIndex()) {
        result.add(p)
        val b = bulges[i] ?: continue
        if (b == 0.0 || i == points.lastIndex) continue
        val q = points[i + 1]
        val k = (1 - b*b) / (4*b)
        val cx = (p.x + q.x)/2 - (q.y - p.y)*k
        val cy = (p.y + q.y)/2 + (q.x - p.x)*k
        val start = atan2(p.y - cy, p.x - cx)
        val r = hypot(p.x - cx, p.y - cy)
        val sweep = 4 * atan(b)
        val steps = ceil(abs(sweep) * 24).toInt()
        for (j in 1 until steps) {
            val a = start + sweep * j / steps
            result.add(Pt(cx + r*cos(a), cy + r*sin(a)))
        }
        require(result.size <= 200000) { "limit" }
    }
    return result
}

// De Boor, using the weights and knots of the control polygon.
private fun spline(e: Entity): List<Pt> {
    val pts = vertices(e, false)
    val p = min(e.n(71, 3.0).toInt(), pts.lastIndex)
    if (p !in 1..10 || pts.size > 5000) return emptyList()
    val knots = e.data.filter { it.first == 40 }.map { it.second.toDouble() }.ifEmpty {
        List(pts.size + p + 1) { (it - p).coerceIn(0, pts.size - p).toDouble() }
    }
    if (knots.size != pts.size + p + 1) return emptyList()
    val weights = e.data.filter { it.first == 41 }.map { it.second.toDouble() }
    var k = p
    val steps = pts.size * 12
    return List(steps + 1) { step ->
        val u = knots[p] + (knots[pts.size] - knots[p]) * step / steps
        while (k < pts.lastIndex && knots[k + 1] <= u) k++
        val a = Array(p + 1) {
            val i = k - p + it
            val w = weights.getOrNull(i) ?: 1.0
            doubleArrayOf(pts[i].x*w, pts[i].y*w, w)
        }
        for (r in 1..p) for (j in p downTo r) {
            val i = k - p + j
            val span = knots[i + p - r + 1] - knots[i]
            val f = if (span == 0.0) 0.0 else (u - knots[i]) / span
            for (n in 0..2) a[j][n] = a[j][n]*f + a[j-1][n]*(1-f)
        }
        Pt(a[p][0]/a[p][2], a[p][1]/a[p][2])
    }
}

internal fun parseDxf(raw: String): Drawing {
    require(!raw.startsWith("AutoCAD Binary DXF") && '\u0000' !in raw) { "binary" }
    require(raw.length <= 16000000) { "limit" }
    val lines = raw.trim().lines()
    require(lines.size % 2 == 0 && lines.size <= 1200000)
    val layers = mutableMapOf<String, Entity>()
    val blocks = mutableMapOf<String, MutableList<Entity>>()
    val entities = mutableListOf<Entity>()
    var block: MutableList<Entity>? = null
    var current = Entity("")
    var section = ""
    var unit = 1.0
    var eof = false
    for (i in lines.indices step 2) {
        val code = lines[i].trim().toInt()
        val value = lines[i + 1].trim()
        if (code == 9 && value == "\$ACADVER") require(lines[i + 3].trim() in
            setOf("AC1009","AC1012","AC1014","AC1015","AC1018","AC1021","AC1024","AC1027","AC1032")) { "version" }
        if (code == 9 && value == "\$INSUNITS") unit = when (lines[i + 3].trim()) {
            "1" -> 25.4
            "2" -> 304.8
            "5" -> 10.0
            "6" -> 1000.0
            "7" -> 1e6
            "14" -> 100.0
            else -> 1.0
        }
        if (code == 0) {
            if (value == "VERTEX" && current.type == "POLYLINE") continue
            current = Entity(value)
            when (value) {
                "SECTION", "SEQEND" -> Unit
                "ENDSEC" -> { section = ""; block = null }
                "EOF" -> eof = true
                "BLOCK" -> block = mutableListOf(current)
                "ENDBLK" -> block = null
                else -> if (section == "ENTITIES") entities.add(current) else block?.add(current)
            }
        } else {
            if (code == 2) when (current.type) {
                "SECTION" -> section = value
                "LAYER" -> layers[value] = current
                "BLOCK" -> block?.let { blocks[value] = it }
            }
            current.data.add(code to value)
        }
    }
    require(eof && entities.isNotEmpty())
    val ignored = linkedSetOf<String>()
    val shapes = mutableListOf<Shape>()
    var budget = 350000
    fun visit(e: Entity, parent: String, depth: Int, byBlock: Int, transform: (Pt) -> Pt) {
        budget -= e.data.size + 1
        require(budget >= 0) { "limit" }
        val layer = e.get(8, "0").let { if (it == "0") parent else it }
        val style = layers[layer]
        val index = e.n(62, 256.0).toInt()
        val color = e.n(420, when (index) {
            0 -> byBlock
            256 -> aci(abs(style?.n(62, 7.0)?.toInt() ?: 7))
            else -> aci(abs(index))
        }.toDouble()).toInt()
        val dash = e.get(6, "BYLAYER").let { if (it == "BYLAYER") style?.get(6).orEmpty() else it }
        val origin = e.point()
        val (x, y) = origin
        val r = e.n(40)
        val a = Math.toRadians(e.n(50))
        var text: String? = null
        val points = when (e.type) {
            "INSERT" -> {
                val b = blocks[e.get(2)]
                if (b == null || depth >= 12) { ignored.add("INSERT"); return }
                val base = b.first().point()
                val sx = e.n(41, 1.0)
                val sy = e.n(42, 1.0)
                for (i in 1 until b.size) visit(b[i], layer, depth + 1, color) {
                    val dx = (it.x - base.x) * sx
                    val dy = (it.y - base.y) * sy
                    transform(Pt(x + dx*cos(a) - dy*sin(a), y + dx*sin(a) + dy*cos(a)))
                }
                return
            }
            "LINE" -> listOf(origin, e.point(11))
            "POLYLINE", "LWPOLYLINE" -> vertices(e, e.n(70).toInt() and 1 != 0)
            "SPLINE" -> spline(e)
            "HATCH" -> {
                val start = e.data.indexOfFirst { it.first == 93 }
                val h = Entity("HATCH")
                h.data.addAll(e.data.drop(start+1).takeWhile { it.first != 97 })
                if (start < 0 || e.n(91, 1.0) != 1.0 || h.data.any { it.first == 72 && it.second != "1" }) emptyList()
                else vertices(h, true)
            }
            "ARC", "CIRCLE", "ELLIPSE" -> {
                val ellipse = e.type == "ELLIPSE"
                val start = if (ellipse) e.n(41) else a
                val end = if (ellipse) e.n(42, 2*PI) else Math.toRadians(e.n(51, 360.0))
                val span = end - start + if (end <= start) 2*PI else 0.0
                val (u,v) = if (ellipse) e.point(11) else Pt(r, 0.0)
                val ratio = if (ellipse) r else 1.0
                List(145) {
                    val t = start + span * it / 144
                    Pt(x + u*cos(t) - v*ratio*sin(t), y + v*cos(t) + u*ratio*sin(t))
                }
            }
            "TEXT", "MTEXT" -> {
                text = e.data.filter { it.first == 1 || it.first == 3 }.joinToString("") { it.second }
                    .replace(Regex("""\\U\+([0-9a-fA-F]{4})""")) { it.groupValues[1].toInt(16).toChar().toString() }
                    .replace("\\P", "\n").replace(Regex("""\\[A-Za-z][^;]*;|[{}]"""), "")
                listOf(origin)
            }
            else -> emptyList()
        }
        if (points.size < 2 && text.isNullOrEmpty()) { ignored.add(e.type); return }
        budget -= points.size
        require(budget >= 0) { "limit" }
        val mapped = points.map(transform)
        require(mapped.all { abs(it.x) <= 1e12 && abs(it.y) <= 1e12 })
        val tip = transform(Pt(x + r*cos(a), y + r*sin(a)))
        val dx = tip.x - mapped.first().x
        val dy = tip.y - mapped.first().y
        shapes.add(Shape(layer, color, dash, mapped, e.type == "HATCH", text, hypot(dx,dy), atan2(dy,dx)))
    }
    for (e in entities) visit(e, "0", 0, 0) { Pt(it.x * unit, it.y * unit) }
    return Drawing(shapes, ignored)
}
