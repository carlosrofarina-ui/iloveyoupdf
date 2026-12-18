import {
  PDFDocument,
  rgb,
  radians,
  moveTo,
  lineTo,
  stroke,
  fill,
  setLineWidth,
  setStrokingColor,
  setFillingColor,
  setDashPattern,
} from "pdf-lib";
import type { PDFPageProxy, OPS } from "pdfjs-dist";
import { nearestAci, parseDxf, type Point, type Drawing } from "./dxf";
export const papers = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
};
export type Options = {
  paper: keyof typeof papers | "fit";
  landscape: boolean;
  scale: number;
  width: number;
  layers: string[];
};
const mm = 72 / 25.4;
export async function toPdf(d: Drawing, o: Options) {
  const selected = new Set(o.layers),
    shapes = d.shapes.filter((s) => selected.has(s.layer));
  if (!shapes.length) throw Error("invalid");
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  for (const s of shapes)
    for (const [x, y] of s.points) {
      left = Math.min(left, x);
      bottom = Math.min(bottom, y);
      right = Math.max(
        right,
        x + (s.text?.length ?? 0) * (s.height ?? 0) * 0.7,
      );
      top = Math.max(top, y + (s.text ? (s.height ?? 0) : 0));
    }
  const w = right - left,
    h = top - bottom;
  let [pw, ph] =
    o.paper === "fit"
      ? [w / (o.scale || 1) + 10, h / (o.scale || 1) + 10]
      : papers[o.paper];
  if (o.landscape && o.paper !== "fit") [pw, ph] = [ph, pw];
  const scale = o.scale
    ? 1 / o.scale
    : o.paper === "fit"
      ? 1
      : Math.min((pw - 10) / (w || 1), (ph - 10) / (h || 1));
  if (!(
    scale > 0 &&
    pw * mm <= 14400 &&
    ph * mm <= 14400 &&
    w * scale <= pw - 9.99 &&
    h * scale <= ph - 9.99
  ))
    throw Error("limit");
  const doc = await PDFDocument.create(),
    page = doc.addPage([pw * mm, ph * mm]);
  const map = ([x, y]: Point): Point => [
    ((x - left) * scale + (pw - w * scale) / 2) * mm,
    ((y - bottom) * scale + (ph - h * scale) / 2) * mm,
  ];
  for (const s of shapes) {
    const c = s.color,
      color = rgb(
        ((c >> 16) & 255) / 255,
        ((c >> 8) & 255) / 255,
        (c & 255) / 255,
      );
    const [x, y] = map(s.points[0]);
    if (s.text) {
      page.drawText(s.text.replace(/[^\x20-\xff\n]/g, "?"), {
        x,
        y,
        color,
        size: (s.height || 2) * scale * mm,
        rotate: radians(s.angle ?? 0),
      });
      continue;
    }
    const dash = /CENTER|DASHDOT/i.test(s.dash)
      ? [10, 3, 2, 3]
      : /DASH|HIDDEN/i.test(s.dash)
        ? [6, 3]
        : /DOT/i.test(s.dash)
          ? [1, 2]
          : [];
    page.pushOperators(
      setStrokingColor(color),
      setFillingColor(color),
      setLineWidth(o.width * mm),
      setDashPattern(dash, 0),
      moveTo(x, y),
    );
    for (const p of s.points.slice(1)) page.pushOperators(lineTo(...map(p)));
    page.pushOperators(s.fill ? fill() : stroke());
  }
  const bytes = await doc.save();
  if ((await PDFDocument.load(bytes)).getPageCount() !== 1)
    throw Error("invalid");
  return bytes;
}
function multiply(a: number[], b: number[]) {
  const [x, y, u, v, e, f] = a,
    [i, j, k, l, g, h] = b;
  return [
    x * i + u * j,
    y * i + v * j,
    x * k + u * l,
    y * k + v * l,
    x * g + u * h + e,
    y * g + v * h + f,
  ];
}
export async function toDxf(page: PDFPageProxy, op: typeof OPS) {
  const list = await page.getOperatorList(),
    view = page.getViewport({ scale: 1 / mm });
  const base = multiply([1, 0, 0, -1, 0, view.height], view.transform);
  let state = { matrix: base, stroke: "#000000", fill: "#000000" };
  // pdf.js separates layout (text content) from painting (showText).
  // Consume visible glyphs in order, since runs may be split or joined.
  const inks: string[] = [];
  let glyph = 0;
  const stack: (typeof state)[] = [],
    out: string[] = [],
    colors = new Set<string>();
  const fmt = (v: number) => {
    if (!Number.isFinite(v)) throw Error("invalid");
    return v.toFixed(5);
  };
  const point = ([x, y]: Point) => [10, fmt(x), 20, fmt(y)];
  function emit(type: string, color: string, data: (number | string)[]) {
    if (out.length >= 45000) throw Error("limit");
    const layer = "C_" + color.slice(1).toUpperCase();
    colors.add(layer);
    out.push(
      [
        0,
        type,
        5,
        (out.length + 256).toString(16).toUpperCase(),
        100,
        "AcDbEntity",
        8,
        layer,
        420,
        parseInt(color.slice(1), 16),
        100,
        type === "TEXT" ? "AcDbText" : "AcDbLine",
        ...data,
        ...(type === "TEXT" ? [100, "AcDbText"] : []),
      ].join("\n"),
    );
  }
  for (let i = 0; i < list.fnArray.length; i++) {
    const f = list.fnArray[i],
      a = list.argsArray[i];
    if (f === op.save || f === op.paintFormXObjectBegin) {
      stack.push(state);
      state = { ...state };
      if (f === op.paintFormXObjectBegin && a[0])
        state.matrix = multiply(state.matrix, a[0]);
    } else if (f === op.restore || f === op.paintFormXObjectEnd)
      state = stack.pop() ?? state;
    else if (f === op.transform) state.matrix = multiply(state.matrix, a);
    else if (f === op.setStrokeRGBColor) state.stroke = a[0];
    else if (f === op.setFillRGBColor) state.fill = a[0];
    else if (f === op.showText || f === op.showSpacedText) {
      for (const g of a[0]) {
        if (typeof g?.unicode === "string")
          for (const ch of g.unicode) if (ch.trim()) inks.push(state.fill);
      }
    } else if (f === op.constructPath && a[0] !== op.endPath) {
      const path = a[1][0] as Float32Array;
      const color = [op.fill, op.eoFill].includes(a[0])
        ? state.fill
        : state.stroke;
      let j = 0,
        start: Point = [0, 0],
        p = start;
      function read(): Point {
        const [a, b, c, d, e, f] = state.matrix,
          x = path[j++],
          y = path[j++];
        return [a * x + c * y + e, b * x + d * y + f];
      }
      function segment(q: Point) {
        if (p[0] !== q[0] || p[1] !== q[1])
          emit("LINE", color, [...point(p), 11, fmt(q[0]), 21, fmt(q[1])]);
        p = q;
      }
      while (j < path.length) {
        const cmd = path[j++];
        if (cmd === 0) p = start = read();
        else if (cmd === 1) segment(read());
        else if (cmd === 4) segment(start);
        else if (cmd === 2 || cmd === 3) {
          const from = p,
            b = read(),
            c = read(),
            d = cmd === 2 ? read() : c;
          for (let k = 1; k <= 32; k++) {
            const t = k / 32,
              u = 1 - t;
            const val = (n: number) =>
              cmd === 2
                ? u ** 3 * from[n] +
                  3 * u * u * t * b[n] +
                  3 * u * t * t * c[n] +
                  t ** 3 * d[n]
                : u * u * from[n] + 2 * u * t * b[n] + t * t * c[n];
            segment([val(0), val(1)]);
          }
        } else throw Error("invalid");
      }
      if (
        [op.closeStroke, op.closeFillStroke, op.closeEOFillStroke].includes(
          a[0],
        )
      )
        segment(start);
    }
  }
  for (const item of (await page.getTextContent()).items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [a, b, c, d, x, y] = multiply(base, item.transform);
    const ink = inks[glyph] ?? "#000000";
    glyph += Array.from(item.str.replace(/\s/g, "")).length;
    emit("TEXT", ink, [
      ...point([x, y]),
      40,
      fmt(Math.hypot(c, d)),
      50,
      fmt((Math.atan2(b, a) * 180) / Math.PI),
      1,
      item.str.replace(
        /[^ -~]/g,
        (ch) => "\\U+" + ch.charCodeAt(0).toString(16).padStart(4, "0"),
      ),
    ]);
  }
  if (!out.length) throw Error("scan");
  const header = [
    0,
    "SECTION",
    2,
    "HEADER",
    9,
    "$ACADVER",
    1,
    "AC1015",
    9,
    "$INSUNITS",
    70,
    4,
    0,
    "ENDSEC",
    0,
    "SECTION",
    2,
    "TABLES",
    0,
    "TABLE",
    2,
    "LAYER",
    5,
    "2",
    100,
    "AcDbSymbolTable",
    70,
    colors.size,
  ];
  let handle = out.length + 256;
  for (const layer of colors)
    header.push(
      0,
      "LAYER",
      5,
      (++handle).toString(16).toUpperCase(),
      330,
      "2",
      100,
      "AcDbSymbolTableRecord",
      100,
      "AcDbLayerTableRecord",
      2,
      layer,
      70,
      0,
      62,
      nearestAci(parseInt(layer.slice(2), 16)),
      420,
      parseInt(layer.slice(2), 16),
      6,
      "CONTINUOUS",
    );
  const result = [
    ...header,
    0,
    "ENDTAB",
    0,
    "ENDSEC",
    0,
    "SECTION",
    2,
    "ENTITIES",
    ...out,
    0,
    "ENDSEC",
    0,
    "EOF",
    "",
  ].join("\n");
  if (!parseDxf(result).shapes.length) throw Error("invalid");
  return result;
}
