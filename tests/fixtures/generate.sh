#!/bin/sh
# Gera os arquivos de teste usados por scripts/smoke-api.sh.
# Roda dentro da imagem do Stirling (tem LibreOffice + ImageMagick), sem dependências no host:
#   docker run --rm -v "$PWD/tests/fixtures:/f" --entrypoint sh stirlingtools/stirling-pdf:3.5.0 /f/generate.sh
set -eu
export HOME=/tmp
out=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
cd "$tmp"
# PDFs "escaneados" multilíngues para o OCR (fra/deu/jpn). Também roda sozinho:
#   ... --entrypoint sh stirlingtools/stirling-pdf:3.5.0 /f/generate.sh ocr
ocr_fixtures() {
  dj=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf
  jp=/usr/share/fonts/truetype/NotoSansJP-Regular.ttf
  scan() { # scan <saida> <fonte> <linha1> <linha2>
    magick -size 1400x400 xc:white -font "$2" -pointsize 72 -fill black \
      -annotate +50+150 "$3" -annotate +50+300 "$4" -density 300 -units PixelsPerInch "$out/$1"
  }
  scan scanned-fra.pdf "$dj" 'Bonjour le monde' 'Ceci est un essai'
  scan scanned-deu.pdf "$dj" 'Guten Morgen Welt' 'Straße und Brücke'
  scan scanned-jpn.pdf "$jp" 'こんにちは世界' '日本語の文書'
}
if [ "${1:-}" = ocr ]; then ocr_fixtures; ls -la "$out"/scanned-*; exit 0; fi

so() { soffice --headless "$@" >/dev/null 2>&1; }

cat > "$out/sample.html" <<'EOF'
<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>teste</title></head><body>
<h1>iloveyoupdf</h1><p>Documento de teste. Contato: teste@example.com.</p>
<p>Segunda linha de texto para extracao.</p></body></html>
EOF

cat > "$out/table.html" <<'EOF2'
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head><body><table border="1" cellpadding="4">
<tr><th>produto</th><th>quantidade</th><th>preco</th></tr>
<tr><td>caneta</td><td>10</td><td>2.5</td></tr>
<tr><td>caderno</td><td>3</td><td>15</td></tr></table></body></html>
EOF2

for i in 1 2 3; do
  printf 'iloveyoupdf pagina %s\nDocumento de teste. Contato: teste@example.com\nSegunda linha de texto para extracao.\n' "$i" > "p$i.txt"
done
printf 'produto,quantidade,preco\ncaneta,10,2.5\ncaderno,3,15\n' > sheet.csv

so --convert-to pdf p1.txt p2.txt p3.txt
so --convert-to docx p1.txt
so --convert-to xlsx sheet.csv
so --infilter=impress_pdf_import --convert-to pptx p1.pdf

qpdf --empty --pages p1.pdf p2.pdf p3.pdf -- "$out/sample.pdf"
cp p2.pdf "$out/sample2.pdf"
cp p1.docx "$out/sample.docx"
cp sheet.xlsx "$out/sample.xlsx"
cp p1.pptx "$out/sample.pptx"

# Imagens com texto (imagem->PDF e OCR) e um PDF "escaneado" (só imagem)
magick -size 1200x400 xc:white -font /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf -pointsize 64 -fill black \
  -annotate +50+150 'Ola mundo OCR' -annotate +50+280 'iloveyoupdf 2026' "$out/sample.png"
magick "$out/sample.png" -quality 90 "$out/sample.jpg"
magick "$out/sample.png" -density 150 -units PixelsPerInch "$out/scanned.pdf"

ocr_fixtures

cd / && rm -rf "$tmp"
ls -la "$out"
