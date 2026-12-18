export type Point = [number, number];
export type Shape = {
  layer: string;
  color: number;
  points: Point[];
  dash: string;
  fill?: boolean;
  text?: string;
  height?: number;
  angle?: number;
};
export type Drawing = { shapes: Shape[]; ignored: string[] };
type Pair = [number, string];
const rad = Math.PI / 180;
function aci(c: number) {
  if (c > 255 || !Number.isInteger(c)) return 0;
  if (c < 10)
    return [
      0, 0xff0000, 0xffff00, 0x00ff00, 0xffff, 255, 0xff00ff, 0, 0x808080,
      0xc0c0c0,
    ][c];
  if (c >= 250) return [51, 80, 105, 130, 190, 255][c - 250] * 0x10101;
  const h = Math.floor(c / 10 - 1) / 4,
    v = [255, 165, 127, 76, 38][Math.floor((c % 10) / 2)];
  const channel = (n: number) =>
    Math.floor(
      v *
        (1 -
          (c % 2 ? 0.5 : 1) *
            Math.max(0, Math.min(1, (n + h) % 6, 4 - ((n + h) % 6)))),
    );
  return channel(5) * 65536 + channel(3) * 256 + channel(1);
}
// DXF 2000 readers without true-color support use the layer ACI.
const palette = Array.from({ length: 255 }, (_, i) => aci(i + 1));
export function nearestAci(color: number) {
  let best = Infinity,
    index = 7;
  for (let i = 0; i < palette.length; i++) {
    const v = palette[i],
      distance =
        ((color >> 16) - (v >> 16)) ** 2 +
        (((color >> 8) & 255) - ((v >> 8) & 255)) ** 2 +
        ((color & 255) - (v & 255)) ** 2;
    if (distance < best) {
      best = distance;
      index = i + 1;
    }
  }
  return index;
}
class Entity {
  data: Pair[] = [];
  constructor(public type: string) {}
  get(c: number, d = "") {
    return this.data.find((p) => p[0] === c)?.[1] ?? d;
  }
  n(c: number, d = 0) {
    const x = Number(this.get(c, String(d)));
    if (!Number.isFinite(x)) throw Error("invalid");
    return x;
  }
  pt(c = 10): Point {
    return [this.n(c), this.n(c + 10)];
  }
}
function sample(n: number, f: (t: number) => Point) {
  return Array.from({ length: n + 1 }, (_, i) => f(i / n));
}
function vertices(e: Entity, closed: boolean) {
  const v: { x: number; y: number; b: number }[] = [];
  for (const [c, s] of e.data) {
    if (c === 10) v.push({ x: +s, y: 0, b: 0 });
    else if (c === 20 && v.length) v[v.length - 1].y = +s;
    else if (c === 42 && v.length) v[v.length - 1].b = +s;
  }
  const pts: Point[] = [];
  for (let i = 0; i < v.length; i++) {
    const { x, y, b } = v[i],
      next = v[i + 1] ?? (closed ? v[0] : null);
    pts.push([x, y]);
    if (b && next) {
      const k = (1 - b * b) / (4 * b),
        cx = (x + next.x) / 2 - (next.y - y) * k,
        cy = (y + next.y) / 2 + (next.x - x) * k;
      const a = Math.atan2(y - cy, x - cx),
        sweep = 4 * Math.atan(b),
        r = Math.hypot(x - cx, y - cy);
      pts.push(
        ...sample(Math.ceil(Math.abs(sweep) * 24), (t) => [
          cx + r * Math.cos(a + t * sweep),
          cy + r * Math.sin(a + t * sweep),
        ]).slice(1, -1),
      );
    }
    if (pts.length > 200000) throw Error("limit");
  }
  if (closed && pts.length) pts.push(pts[0]);
  return pts;
}
// De Boor in homogeneous coordinates, including rational splines.
function spline(e: Entity) {
  const pts = vertices(e, false),
    p = Math.min(e.n(71, 3), pts.length - 1);
  if (p < 1 || p > 10 || !Number.isInteger(p) || pts.length > 5000) return [];
  const knots = e.data.filter((x) => x[0] === 40).map((x) => +x[1]),
    weights = e.data.filter((x) => x[0] === 41).map((x) => +x[1]);
  if (!knots.length)
    for (let i = 0; i <= pts.length + p; i++)
      knots.push(Math.max(0, Math.min(pts.length - p, i - p)));
  if (knots.length !== pts.length + p + 1) return [];
  let k = p;
  return sample(pts.length * 12, (t) => {
    const u = knots[p] + t * (knots[pts.length] - knots[p]);
    while (k < pts.length - 1 && knots[k + 1] <= u) k++;
    const a = pts.slice(k - p, k + 1).map(([x, y], i) => {
      const w = weights[k - p + i] ?? 1;
      return [x * w, y * w, w];
    });
    for (let r = 1; r <= p; r++)
      for (let j = p; j >= r; j--) {
        const i = k - p + j,
          f = (u - knots[i]) / (knots[i + p - r + 1] - knots[i] || 1);
        a[j] = a[j].map((x, l) => x * f + a[j - 1][l] * (1 - f));
      }
    return [a[p][0] / a[p][2], a[p][1] / a[p][2]];
  });
}
export function parseDxf(raw: string): Drawing {
  if (raw.startsWith("AutoCAD Binary DXF") || raw.includes("\0"))
    throw Error("binary");
  if (raw.length > 16000000) throw Error("limit");
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length % 2 || lines.length > 1200000) throw Error("invalid");
  const layers = new Map<string, Entity>(),
    blocks = new Map<string, Entity[]>(),
    entities: Entity[] = [];
  let section = "",
    current = new Entity(""),
    block: Entity[] | undefined,
    unit = 1,
    eof = false;
  for (let i = 0; i < lines.length; i += 2) {
    const c = Number(lines[i]),
      v = lines[i + 1].trim();
    if (
      c === 9 &&
      v === "$ACADVER" &&
      !/^AC(1009|1012|1014|1015|1018|1021|1024|1027|1032)$/.test(
        lines[i + 3]?.trim(),
      )
    )
      throw Error("version");
    if (c === 9 && v === "$INSUNITS")
      unit =
        (
          {
            1: 25.4,
            2: 304.8,
            4: 1,
            5: 10,
            6: 1000,
            7: 1e6,
            14: 100,
          } as Record<number, number>
        )[+lines[i + 3]] ?? 1;
    if (c === 0) {
      if (v === "VERTEX" && current.type === "POLYLINE") continue;
      current = new Entity(v);
      if (v === "ENDSEC") {
        section = "";
        block = undefined;
      } else if (v === "EOF") eof = true;
      else if (v === "BLOCK") block = [current];
      else if (v === "ENDBLK") block = undefined;
      else if (v !== "SEQEND" && v !== "SECTION") {
        if (section === "ENTITIES") entities.push(current);
        else block?.push(current);
      }
    } else {
      if (c === 2 && current.type === "SECTION") section = v;
      if (c === 2 && current.type === "LAYER") layers.set(v, current);
      if (c === 2 && current.type === "BLOCK" && block) blocks.set(v, block);
      current.data.push([c, v]);
    }
  }
  if (!eof || !entities.length) throw Error("invalid");
  const shapes: Shape[] = [],
    ignored = new Set<string>();
  let budget = 350000;
  function visit(
    e: Entity,
    transform: (p: Point) => Point,
    parent = "0",
    depth = 0,
    byBlock = 0,
  ) {
    if ((budget -= e.data.length + 1) < 0) throw Error("limit");
    const layer = e.get(8, "0") === "0" ? parent : e.get(8),
      style = layers.get(layer),
      index = e.n(62, 256);
    const color = e.n(
      420,
      index === 0
        ? byBlock
        : aci(Math.abs(index === 256 ? (style?.n(62, 7) ?? 7) : index)),
    );
    const dash =
      e.get(6, "BYLAYER") === "BYLAYER" ? (style?.get(6) ?? "") : e.get(6);
    const [x, y] = e.pt(),
      a = e.n(50) * rad,
      r = e.n(40);
    let points: Point[] = [],
      text: string | undefined;
    switch (e.type) {
      case "INSERT": {
        const b = blocks.get(e.get(2));
        if (!b || depth >= 12) {
          ignored.add("INSERT");
          return;
        }
        const [bx, by] = b[0].pt(),
          sx = e.n(41, 1),
          sy = e.n(42, 1);
        for (let i = 1; i < b.length; i++)
          visit(
            b[i],
            ([u, v]) =>
              transform([
                x + (u - bx) * sx * Math.cos(a) - (v - by) * sy * Math.sin(a),
                y + (u - bx) * sx * Math.sin(a) + (v - by) * sy * Math.cos(a),
              ]),
            layer,
            depth + 1,
            color,
          );
        return;
      }
      case "LINE":
        points = [[x, y], e.pt(11)];
        break;
      case "POLYLINE":
      case "LWPOLYLINE":
        points = vertices(e, !!(e.n(70) & 1));
        break;
      case "HATCH": {
        const h = new Entity("HATCH"),
          start = e.data.findIndex((p) => p[0] === 93);
        if (start < 0 || e.n(91, 1) !== 1) {
          ignored.add("HATCH");
          return;
        }
        h.data = e.data.slice(start + 1);
        const end = h.data.findIndex((p) => p[0] === 97);
        if (end >= 0) h.data = h.data.slice(0, end);
        if (h.data.some((p) => p[0] === 72 && p[1] !== "1")) {
          ignored.add("HATCH");
          return;
        }
        points = vertices(h, true);
        break;
      }
      case "SPLINE":
        points = spline(e);
        break;
      case "ARC":
      case "CIRCLE":
      case "ELLIPSE": {
        const ellipse = e.type === "ELLIPSE",
          start = ellipse ? e.n(41) : a,
          end = ellipse ? e.n(42, 2 * Math.PI) : e.n(51, 360) * rad;
        const span = end - start + (end <= start ? 2 * Math.PI : 0),
          [u, v] = ellipse ? e.pt(11) : [r, 0],
          ratio = ellipse ? r : 1;
        points = sample(144, (t) => {
          const q = start + span * t;
          return [
            x + u * Math.cos(q) - v * ratio * Math.sin(q),
            y + v * Math.cos(q) + u * ratio * Math.sin(q),
          ];
        });
        break;
      }
      case "TEXT":
      case "MTEXT":
        text = e.data
          .filter((p) => p[0] === 3 || p[0] === 1)
          .map((p) => p[1])
          .join("")
          .replace(/\\U\+([0-9a-f]{4})/gi, (_, hex) =>
            String.fromCharCode(parseInt(hex, 16)),
          )
          .replace(/\\P/g, "\n")
          .replace(/\\[A-Za-z][^;]*;|[{}]/g, "");
        points = [[x, y]];
        break;
      default:
        ignored.add(e.type);
        return;
    }
    if (points.length < 2 && !text) {
      ignored.add(e.type);
      return;
    }
    if ((budget -= points.length) < 0) throw Error("limit");
    points = points.map(transform);
    if (
      points.some((p) =>
        p.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e12),
      )
    )
      throw Error("invalid");
    const [u, v] = transform([x + r * Math.cos(a), y + r * Math.sin(a)]),
      [px, py] = points[0];
    shapes.push({
      layer,
      color,
      dash,
      points,
      fill: e.type === "HATCH",
      text,
      height: Math.hypot(u - px, v - py),
      angle: Math.atan2(v - py, u - px),
    });
  }
  for (const e of entities) visit(e, ([x, y]) => [x * unit, y * unit]);
  return { shapes, ignored: [...ignored] };
}
