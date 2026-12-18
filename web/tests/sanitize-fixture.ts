/** A synthetic "dirty" PDF: JavaScript, an attachment, external links, metadata, XMP, a hidden annotation and a hidden layer. */
import { PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib";

export async function dirtyPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Relatório secreto"); pdf.setAuthor("Fulano de Teste"); pdf.setKeywords(["interno"]);
  const page = pdf.addPage([400, 300]);
  page.drawText("Documento de teste", { x: 40, y: 250, size: 18, font: await pdf.embedFont(StandardFonts.Helvetica) });
  const ctx = pdf.context;
  const js = ctx.obj({ Type: "Action", S: "JavaScript", JS: PDFString.of("app.alert('oi')") });
  pdf.catalog.set(PDFName.of("OpenAction"), ctx.register(js));
  pdf.catalog.set(PDFName.of("Names"), ctx.obj({ JavaScript: ctx.obj({ Names: [PDFString.of("init"), ctx.register(ctx.obj({ S: "JavaScript", JS: PDFString.of("1+1") }))] }) }));
  await pdf.attach(new TextEncoder().encode("segredo"), "anexo.txt", { mimeType: "text/plain" });
  const link = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [40, 200, 200, 220], Border: [0, 0, 0], A: { S: "URI", URI: PDFString.of("https://example.com/rastreio") } }));
  const hidden = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], F: 2, Contents: PDFString.of("nota escondida") }));
  page.node.set(PDFName.of("Annots"), ctx.obj([link, hidden]));
  const xmp = ctx.stream('<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"/><?xpacket end="w"?>', { Type: "Metadata", Subtype: "XML" });
  pdf.catalog.set(PDFName.of("Metadata"), ctx.register(xmp));
  const ocg = ctx.register(ctx.obj({ Type: "OCG", Name: PDFString.of("Camada oculta") }));
  pdf.catalog.set(PDFName.of("OCProperties"), ctx.obj({ OCGs: [ocg], D: { OFF: [ocg] } }));
  return pdf.save({ useObjectStreams: false });
}
