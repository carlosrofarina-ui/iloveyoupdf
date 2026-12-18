package com.iloveyoupdf.app.danfe

/**
 * Minimal XML reader for NF-e documents (mirror of web/src/lib/danfe/xml.ts): elements, attributes, text,
 * CDATA and entities; namespace prefixes are dropped; DOCTYPE is refused (no entity expansion).
 */
class XNode(val name: String, val attrs: Map<String, String>, val children: MutableList<XNode> = mutableListOf()) {
    val text = StringBuilder()
    fun child(path: String): XNode? {
        var cur: XNode? = this
        for (p in path.split('/')) cur = cur?.children?.firstOrNull { it.name == p } ?: return null
        return cur
    }
    fun all(name: String): List<XNode> = children.filter { it.name == name }
    fun find(name: String): XNode? {
        for (c in children) { if (c.name == name) return c; c.find(name)?.let { return it } }
        return null
    }
    fun txt(path: String): String = child(path)?.text?.toString()?.trim() ?: ""
}

class XmlException(msg: String) : Exception(msg)

object Xml {
    private val ENT = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'")
    private val entityRe = Regex("&(#x[0-9a-fA-F]+|#\\d+|\\w+);")
    private val attrRe = Regex("([\\w.:-]+)\\s*=\\s*(\"([^\"]*)\"|'([^']*)')")
    private val nameRe = Regex("^([\\w.:-]+)")

    fun decode(s: String): String = entityRe.replace(s) { m ->
        val e = m.groupValues[1]
        if (e.startsWith("#")) {
            val n = if (e.startsWith("#x") || e.startsWith("#X")) e.substring(2).toIntOrNull(16) else e.substring(1).toIntOrNull()
            if (n != null && n in 1..0x10FFFF) String(Character.toChars(n)) else ""
        } else ENT[e] ?: m.value
    }

    private fun local(n: String) = n.substringAfter(':')

    fun parse(src: String): XNode {
        val s = src.removePrefix("\uFEFF")
        if (s.contains("<!DOCTYPE", ignoreCase = true)) throw XmlException("doctype")
        val root = XNode("#root", emptyMap())
        val stack = ArrayDeque<XNode>().apply { addLast(root) }
        var i = 0
        while (i < s.length) {
            val lt = s.indexOf('<', i)
            val top = stack.last()
            if (lt < 0) { if (s.substring(i).isNotBlank()) throw XmlException("text"); break }
            if (lt > i) top.text.append(decode(s.substring(i, lt)))
            fun skip(open: String, close: String): Boolean {
                if (!s.startsWith(open, lt)) return false
                val e = s.indexOf(close, lt)
                if (e < 0) throw XmlException("unclosed $open")
                if (open == "<![CDATA[") top.text.append(s, lt + 9, e)
                i = e + close.length
                return true
            }
            if (skip("<!--", "-->") || skip("<![CDATA[", "]]>") || skip("<?", "?>")) continue
            val gt = s.indexOf('>', lt)
            if (gt < 0) throw XmlException("tag")
            val body = s.substring(lt + 1, gt)
            i = gt + 1
            if (body.startsWith("/")) {
                val name = local(body.substring(1).trim())
                if (stack.size < 2 || stack.last().name != name) throw XmlException("mismatch")
                stack.removeLast()
                continue
            }
            val m = nameRe.find(body) ?: throw XmlException("tag")
            val attrs = attrRe.findAll(body.substring(m.value.length)).associate { a ->
                local(a.groupValues[1]) to decode(a.groups[3]?.value ?: a.groups[4]?.value ?: "")
            }
            val node = XNode(local(m.value), attrs)
            top.children.add(node)
            if (!body.endsWith("/")) stack.addLast(node)
        }
        if (stack.size != 1) throw XmlException("unclosed")
        return root.children.singleOrNull() ?: throw XmlException("root")
    }
}
