import { it, expect } from "vitest";
import { PDFDocument, rgb, degrees } from "pdf-lib";
import { parseDxf } from "@/lib/cad/dxf";
import { toPdf, toDxf } from "@/lib/cad/pdf";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
const wrap = (s: string) =>
  "0\nSECTION\n2\nENTITIES\n" +
  s.replaceAll(" ", "\n") +
  "\n0\nENDSEC\n0\nEOF\n";
it("rejects binary, malformed and unknown versions", () => {
  expect(() => parseDxf("AutoCAD Binary DXF")).toThrow("binary");
  expect(() => parseDxf("invalid")).toThrow("invalid");
  expect(() => parseDxf("9\n$ACADVER\n1\nAC9999\n" + wrap("0 LINE"))).toThrow(
    "version",
  );
});
it("reads blocks, colors, layers and reports skipped entities", () => {
  const d = parseDxf(
    "0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nB\n0\nLINE\n10\n1\n20\n0\n11\n2\n21\n0\n0\nENDBLK\n0\nENDSEC\n" +
      wrap(
        "0 INSERT 2 B 8 walls 10 7 20 8 50 90 0 DIMENSION 0 CIRCLE 8 blue 62 5 40 2",
      ),
  );
  expect(d.ignored).toEqual(["DIMENSION"]);
  expect(d.shapes[0].layer).toBe("walls");
  expect(d.shapes[0].points[0]).toEqual([7, 9]);
  expect(d.shapes[1].color).toBe(255);
});
it("reads curved and legacy polylines, arc, ellipse, spline, text and solid hatch", () => {
  const d = parseDxf(
    wrap(
      "0 LWPOLYLINE 10 0 20 0 42 1 10 2 20 0 0 POLYLINE 70 1 0 VERTEX 10 0 20 0 0 VERTEX 10 2 20 2 0 SEQEND 0 ARC 40 5 50 0 51 90 0 ELLIPSE 11 5 21 0 40 0.5 0 SPLINE 71 2 10 0 20 0 10 1 20 2 10 2 20 0 0 MTEXT 1 abc 40 3 0 HATCH 92 2 93 3 10 0 20 0 10 1 20 0 10 1 20 1",
    ),
  );
  expect(d.shapes).toHaveLength(7);
  expect(d.shapes[0].points.length).toBeGreaterThan(5);
  expect(d.shapes[6].fill).toBe(true);
});
async function extract(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes, useSystemFonts: true }).promise;
  try {
    return parseDxf(await toDxf(await doc.getPage(1), OPS));
  } finally {
    await doc.loadingTask.destroy();
  }
}
it("round trips vector dimensions and Y direction within 0.05 mm", async () => {
  const doc = await PDFDocument.create(),
    p = doc.addPage();
  p.drawLine({
    start: { x: 20, y: 40 },
    end: { x: 92, y: 76 },
    color: rgb(1, 0, 0),
  });
  p.drawText("CAD", { x: 30, y: 10, size: 10 });
  p.drawRectangle({ x: 20, y: 30, width: 20, height: 15 });
  p.drawCircle({ x: 30, y: 80, size: 5 });
  const d = await extract(await doc.save());
  expect(d.shapes.some((s) => s.text?.includes("CAD"))).toBe(true);
  expect(d.shapes.length).toBeGreaterThan(10);
  for (const drawing of [
    d,
    await extract(
      await toPdf(d, {
        paper: "fit",
        scale: 1,
        width: 0.25,
        landscape: false,
        layers: ["C_FF0000"],
      }),
    ),
  ]) {
    const s = drawing.shapes.find((x) => x.layer === "C_FF0000")!;
    expect(s.points[1][0] - s.points[0][0]).toBeCloseTo(25.4, 1);
    expect(s.points[1][1] - s.points[0][1]).toBeCloseTo(12.7, 1);
  }
});
it("rejects an image-only page", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  await expect(extract(await doc.save())).rejects.toThrow("scan");
});
it("keeps the color and escaped accents of text on its own layer", async () => {
  const pdf = await PDFDocument.create();
  pdf
    .addPage()
    .drawText("Café", { x: 20, y: 10, size: 12, color: rgb(1, 0, 0) });
  const d = await extract(await pdf.save());
  expect(d.shapes[0]).toMatchObject({ layer: "C_FF0000", text: "Café" });
});
it("reads layer styling and converts inches to millimetres", () => {
  const d = parseDxf(
    "9\n$INSUNITS\n70\n1\n0\nSECTION\n2\nTABLES\n0\nLAYER\n2\nA\n62\n1\n6\nDASHED\n0\nENDSEC\n" +
      wrap("0 LINE 8 A 10 0 20 0 11 1 21 2"),
  );
  expect(d.shapes[0]).toMatchObject({
    color: 0xff0000,
    dash: "DASHED",
    points: [
      [0, 0],
      [25.4, 50.8],
    ],
  });
});
it("keeps crop and rotation in a Cartesian system", async () => {
  const pdf = await PDFDocument.create(),
    page = pdf.addPage();
  page.setCropBox(20, 30, 100, 200);
  page.setRotation(degrees(90));
  page.drawLine({ start: { x: 20, y: 30 }, end: { x: 92, y: 66 } });
  const [a, b] = (await extract(await pdf.save())).shapes[0].points;
  expect(b[0] - a[0]).toBeCloseTo(12.7, 2);
  expect(b[1] - a[1]).toBeCloseTo(-25.4, 2);
});
