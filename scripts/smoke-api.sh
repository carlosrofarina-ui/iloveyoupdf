#!/usr/bin/env bash
# Smoke test da API do Stirling-PDF: um POST real por ferramenta do iloveyoupdf.
# Sai != 0 se alguma ferramenta falhar.
#
# Uso (da raiz do repo, com `docker compose up -d stirling` rodando):
#   scripts/smoke-api.sh
# O Stirling não tem porta pública, então o script se re-executa dentro de um
# container efêmero (mesma imagem, tem curl/openssl/pdftotext) na rede interna.
# Para apontar para outra instância já acessível: STIRLING_URL=http://host:8080 IN_CONTAINER=1 scripts/smoke-api.sh
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)

if [[ -z "${IN_CONTAINER:-}" ]]; then
  NET=${SMOKE_NETWORK:-iloveyoupdf_internal}
  IMAGE=${STIRLING_IMAGE:-stirlingtools/stirling-pdf:3.5.0}
  exec docker run --rm --network "$NET" -e IN_CONTAINER=1 \
    -e STIRLING_URL="${STIRLING_URL:-http://stirling:8080}" \
    -v "$ROOT:/w:ro" --entrypoint bash "$IMAGE" /w/scripts/smoke-api.sh
fi

BASE=${STIRLING_URL:-http://stirling:8080}/api/v1
FX=${FIXTURES:-$ROOT/tests/fixtures}
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
pass=0; fail=0; failed=()

# magic <file> <kind>: confere o tipo real do arquivo retornado
magic() {
  local f=$1 kind=$2 head
  head=$(head -c 8 "$f" | od -An -tx1 | tr -d ' \n')
  case $kind in
    pdf)  [[ $head == 25504446* ]] ;;                 # %PDF
    zip)  [[ $head == 504b0304* ]] ;;                 # docx/pptx/xlsx/zip
    jpg)  [[ $head == ffd8ff* ]] ;;
    png)  [[ $head == 89504e47* ]] ;;
    img)  [[ $head == ffd8ff* || $head == 89504e47* || $head == 504b0304* ]] ;;
    txt)  [[ -s $f ]] && ! [[ $head == 25504446* ]] ;;
    *) return 1 ;;
  esac
}

# t <nome> <tipo-esperado> <endpoint> [args curl...] [-- check-extra]
t() {
  local name=$1 kind=$2 ep=$3; shift 3
  local f="$OUT/$(echo "$name" | tr -c 'a-zA-Z0-9' _)"
  local code
  code=$(curl -sS -o "$f" -w '%{http_code}' --max-time 300 -X POST "$BASE/$ep" "$@" 2>"$f.err")
  if [[ $code == 200 ]] && magic "$f" "$kind"; then
    printf 'PASS  %-24s %-32s %s %s bytes\n' "$name" "$ep" "$code" "$(wc -c <"$f")"
    pass=$((pass+1)); LAST=$f; return 0
  fi
  printf 'FAIL  %-24s %-32s %s %s\n' "$name" "$ep" "$code" "$(head -c 300 "$f" "$f.err" 2>/dev/null | tr '\n' ' ')"
  fail=$((fail+1)); failed+=("$name"); LAST=; return 1
}

# check <nome> <condição>: asserção extra sobre o último resultado
check() {
  local name=$1; shift
  if "$@"; then return 0; fi
  printf 'FAIL  %-24s conteúdo inesperado (%s)\n' "$name" "$*"
  fail=$((fail+1)); pass=$((pass-1)); failed+=("$name(conteúdo)")
}
pages() { pdfinfo "$1" 2>/dev/null | awk '/^Pages:/{print $2}'; }
has_text() { pdftotext "$1" - 2>/dev/null | grep -qi -- "$2"; }

echo "Stirling: $BASE"
curl -fsS "$BASE/info/status" || { echo "FAIL  Stirling indisponível"; exit 1; }
echo

PDF=$FX/sample.pdf   # 3 páginas com texto

t mesclar pdf general/merge-pdfs -F "fileInput=@$PDF" -F "fileInput=@$FX/sample2.pdf" -F sortType=orderProvided -F removeCertSign=true \
  && check mesclar test "$(pages "$LAST")" = 4
t dividir zip general/split-pages -F "fileInput=@$PDF" -F pageNumbers=1,2
t comprimir pdf misc/compress-pdf -F "fileInput=@$PDF" -F optimizeLevel=5 -F linearize=false -F normalize=false -F grayscale=false
t pdf-word zip convert/pdf/word -F "fileInput=@$PDF" -F outputFormat=docx
t pdf-powerpoint zip convert/pdf/presentation -F "fileInput=@$PDF" -F outputFormat=pptx
# PDF->Excel extrai TABELAS (tabula): PDF sem tabela devolve 204. Usa um PDF com tabela (gerado do table.html).
curl -sS -o "$OUT/table.pdf" -F "fileInput=@$FX/table.html" -F zoom=1 "$BASE/convert/html/pdf"
t pdf-excel zip convert/pdf/xlsx -F "fileInput=@$OUT/table.pdf" -F pageNumbers=all
t word-pdf pdf convert/file/pdf -F "fileInput=@$FX/sample.docx" && check word-pdf has_text "$LAST" iloveyoupdf
t powerpoint-pdf pdf convert/file/pdf -F "fileInput=@$FX/sample.pptx"
t excel-pdf pdf convert/file/pdf -F "fileInput=@$FX/sample.xlsx" && check excel-pdf has_text "$LAST" caneta
t pdf-jpg img convert/pdf/img -F "fileInput=@$PDF" -F imageFormat=jpg -F singleOrMultiple=multiple -F colorType=color -F dpi=100
t imagem-pdf pdf convert/img/pdf -F "fileInput=@$FX/sample.jpg" -F "fileInput=@$FX/sample.png" -F fitOption=maintainAspectRatio -F colorType=color -F autoRotate=false \
  && check imagem-pdf test "$(pages "$LAST")" = 2
t html-pdf pdf convert/html/pdf -F "fileInput=@$FX/sample.html" -F zoom=1 && check html-pdf has_text "$LAST" iloveyoupdf
t numeros-pagina pdf misc/add-page-numbers -F "fileInput=@$PDF" -F fontType=helvetica -F position=8 -F customText='{n}/{total}' \
  && check numeros-pagina has_text "$LAST" '1/3'
t marca-dagua pdf security/add-watermark -F "fileInput=@$PDF" -F watermarkType=text -F watermarkText=CONFIDENCIAL -F opacity=0.3 -F fontSize=30 \
  && check marca-dagua has_text "$LAST" CONFIDENCIAL
t girar pdf general/rotate-pdf -F "fileInput=@$PDF" -F angle=90
t proteger pdf security/add-password -F "fileInput=@$PDF" -F password=1234 -F ownerPassword=1234 -F keyLength=256 \
  && { cp "$LAST" "$OUT/locked.pdf"; check proteger bash -c "! pdftotext '$OUT/locked.pdf' - >/dev/null 2>&1"; }
t desbloquear pdf security/remove-password -F "fileInput=@$OUT/locked.pdf" -F password=1234 && check desbloquear has_text "$LAST" iloveyoupdf
t organizar pdf general/rearrange-pages -F "fileInput=@$PDF" -F customMode=CUSTOM -F pageNumbers=3,1,2 \
  && check organizar bash -c "pdftotext -f 1 -l 1 '$LAST' - | grep -q 'pagina 3'"
t remover-paginas pdf general/remove-pages -F "fileInput=@$PDF" -F pageNumbers=2 && check remover-paginas test "$(pages "$LAST")" = 2
t reparar pdf misc/repair -F "fileInput=@$PDF"

# Assinar: (a) assinatura digital com certificado PKCS12 (autoassinado só p/ teste); (b) assinatura visual = imagem
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$OUT/k.pem" -out "$OUT/c.pem" -days 2 -subj "/CN=iloveyoupdf-teste" 2>/dev/null
openssl pkcs12 -export -inkey "$OUT/k.pem" -in "$OUT/c.pem" -out "$OUT/c.p12" -passout pass:1234 2>/dev/null
t assinar-certificado pdf security/cert-sign -F "fileInput=@$PDF" -F certType=PKCS12 -F "p12File=@$OUT/c.p12" -F password=1234 \
  -F showSignature=true -F showLogo=false -F name=Teste -F reason=Aprovado -F location=Brasil -F pageNumber=1 \
  && check assinar-certificado grep -aq '/ByteRange' "$LAST"
t assinar-imagem pdf misc/add-image -F "fileInput=@$PDF" -F "imageFile=@$FX/sample.png" -F x=50 -F y=50 -F everyPage=false

t extrair-texto txt convert/pdf/text -F "fileInput=@$PDF" -F outputFormat=txt && check extrair-texto grep -q iloveyoupdf "$LAST"
t ocr pdf misc/ocr-pdf -F "fileInput=@$FX/scanned.pdf" -F languages=por -F languages=eng -F languages=spa -F ocrType=force-ocr -F ocrRenderType=sandwich \
  && check ocr has_text "$LAST" mundo
# OCR em outros idiomas (modelos tessdata_fast do volume, ver OCR_LANGS)
t ocr-fra pdf misc/ocr-pdf -F "fileInput=@$FX/scanned-fra.pdf" -F languages=fra -F ocrType=force-ocr -F ocrRenderType=sandwich \
  && check ocr-fra has_text "$LAST" bonjour
t ocr-deu pdf misc/ocr-pdf -F "fileInput=@$FX/scanned-deu.pdf" -F languages=deu -F ocrType=force-ocr -F ocrRenderType=sandwich \
  && check ocr-deu has_text "$LAST" 'Straße'
t ocr-jpn pdf misc/ocr-pdf -F "fileInput=@$FX/scanned-jpn.pdf" -F languages=jpn -F ocrType=force-ocr -F ocrRenderType=sandwich \
  && check ocr-jpn bash -c "pdftotext '$LAST' - | tr -d ' ' | grep -q '世界'"
t pdf-pdfa pdf convert/pdf/pdfa -F "fileInput=@$PDF" -F outputFormat=pdfa-2b && check pdf-pdfa grep -aq 'pdfaid' "$LAST"
t recortar pdf general/crop -F "fileInput=@$PDF" -F x=0 -F y=400 -F width=595 -F height=442
t redigir pdf security/auto-redact -F "fileInput=@$PDF" -F listOfText=teste@example.com -F useRegex=false -F wholeWordSearch=false \
  -F redactColor=#000000 -F customPadding=0 -F convertPDFToImage=true \
  && check redigir bash -c "! pdftotext '$LAST' - | grep -q 'teste@example.com'"
# Comparar: o Stirling 3.x não tem endpoint de comparação (é feito no cliente).
# O site compara o texto extraído de dois PDFs (convert/pdf/text). Verifica-se aqui essa base:
t comparar-base txt convert/pdf/text -F "fileInput=@$FX/sample2.pdf" -F outputFormat=txt && check comparar-base grep -q 'pagina 2' "$LAST"

echo
echo "Resultado: $pass ok, $fail falha(s)"
if (( fail > 0 )); then echo "Falharam: ${failed[*]}"; exit 1; fi
