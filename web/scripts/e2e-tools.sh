#!/usr/bin/env bash
# E2E of every server-side tool THROUGH THE SITE's proxy (POST $BASE_URL/api/tools/<tool>)
# against the real Stirling-PDF. Checks HTTP status + real file type + content. Exits != 0 on failure.
# Usage (repo root, with `docker compose up -d web` running): web/scripts/e2e-tools.sh
# Needs: curl, pdfinfo, pdftotext, unzip (poppler-utils).
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BASE=${BASE_URL:-http://localhost:3080}/api/tools
FX=${FIXTURES:-$ROOT/tests/fixtures}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
pass=0; fail=0; failed=(); LAST=

magic() {
  local h; h=$(head -c 8 "$1" | od -An -tx1 | tr -d ' \n')
  case $2 in
    pdf) [[ $h == 25504446* ]] ;;
    zip) [[ $h == 504b0304* ]] ;;
    img) [[ $h == ffd8ff* || $h == 504b0304* ]] ;;
    txt) [[ -s $1 && $h != 25504446* ]] ;;
    json) grep -q '"error"' "$1" ;;
  esac
}
# t <tool> <kind> <expected-status> [curl -F args...]
t() {
  local tool=$1 kind=$2 want=$3; shift 3
  local f="$OUT/$tool.$RANDOM" code ct
  read -r code ct < <(curl -sS -o "$f" -w '%{http_code} %{content_type}\n' --max-time 300 "$@" "$BASE/$tool")
  if [[ $code == "$want" ]] && magic "$f" "$kind"; then
    printf 'PASS  %-20s %s %-40s %s bytes\n' "$tool" "$code" "$ct" "$(wc -c <"$f")"; pass=$((pass+1)); LAST=$f; return 0
  fi
  printf 'FAIL  %-20s %s %-40s %s\n' "$tool" "$code" "$ct" "$(head -c 200 "$f" | tr -c '[:print:]' ' ')"
  fail=$((fail+1)); failed+=("$tool"); LAST=; return 1
}
check() { local n=$1; shift; "$@" && return 0; printf 'FAIL  %-20s content check: %s\n' "$n" "$*"; fail=$((fail+1)); pass=$((pass-1)); failed+=("$n(content)"); }
pages() { pdfinfo "$1" 2>/dev/null | awk '/^Pages:/{print $2}'; }
# No "grep -q" after a pipe: with pipefail, grep -q exits on the first match, the producer dies of SIGPIPE (141)
# and the check fails at random (more often on a busy host). grep without -q reads the whole input.
has() { pdftotext -raw "$1" - 2>/dev/null | grep -i -- "$2" >/dev/null; }
zhas() { unzip -l "$1" 2>/dev/null | grep -iE -- "$2" >/dev/null; }

PDF=$FX/sample.pdf; P=(-F "fileInput=@$PDF")
echo "Site proxy: $BASE"

t merge-pdf pdf 200 -F "fileInput=@$PDF" -F "fileInput=@$FX/sample2.pdf" && check merge-pdf test "$(pages "$LAST")" = 4
t split-pdf zip 200 "${P[@]}" -F pageNumbers=1,2 && check split-pdf zhas "$LAST" '\.pdf'
t organize-pdf pdf 200 "${P[@]}" -F customMode=CUSTOM -F pageOrder=3,1,2 && check organize-pdf bash -c "pdftotext -f 1 -l 1 '$LAST' - | grep -qi 'pagina 3'"
t rotate-pdf pdf 200 "${P[@]}" -F angle=90 && check rotate-pdf bash -c "pdfinfo '$LAST' | grep -q 'Page rot:.*90'"
t compress-pdf pdf 200 "${P[@]}" -F optimizeLevel=5
t repair-pdf pdf 200 "${P[@]}"
t ocr-pdf pdf 200 -F "fileInput=@$FX/scanned.pdf" -F languages=por && check ocr-pdf has "$LAST" mundo
t pdf-to-pdfa pdf 200 "${P[@]}" -F outputFormat=pdfa-2b && check pdf-to-pdfa grep -aq pdfaid "$LAST"
t word-to-pdf pdf 200 -F "fileInput=@$FX/sample.docx" && check word-to-pdf has "$LAST" iloveyoupdf
t powerpoint-to-pdf pdf 200 -F "fileInput=@$FX/sample.pptx"
t excel-to-pdf pdf 200 -F "fileInput=@$FX/sample.xlsx" && check excel-to-pdf has "$LAST" caneta
t jpg-to-pdf pdf 200 -F "fileInput=@$FX/sample.jpg" -F "fileInput=@$FX/sample.png" -F fitOption=maintainAspectRatio && check jpg-to-pdf test "$(pages "$LAST")" = 2
# tiff-to-pdf: the app sends TIFFs here (the site converts them in the browser)
t tiff-to-pdf pdf 200 -F "fileInput=@$FX/sample.tiff" && check tiff-to-pdf test "$(pages "$LAST")" = 2
t html-to-pdf pdf 200 -F "fileInput=@$FX/sample.html" && check html-to-pdf has "$LAST" iloveyoupdf
t html-to-pdf pdf 200 -F "fileInput=@$FX/table.html" && cp "$LAST" "$OUT/table.pdf"
t pdf-to-word zip 200 "${P[@]}" && check pdf-to-word zhas "$LAST" 'word/document.xml'
t pdf-to-powerpoint zip 200 "${P[@]}" && check pdf-to-powerpoint zhas "$LAST" 'ppt/'
t pdf-to-excel zip 200 -F "fileInput=@$OUT/table.pdf" && check pdf-to-excel zhas "$LAST" 'xl/'
t pdf-to-excel json 422 "${P[@]}" && check pdf-to-excel grep -q no_tables "$LAST"
t pdf-to-jpg img 200 "${P[@]}" -F dpi=72
t extract-text txt 200 "${P[@]}" && check extract-text grep -qi iloveyoupdf "$LAST"
t page-numbers pdf 200 "${P[@]}" -F position=8 -F startingNumber=1 -F 'customText={n}/{total}' && check page-numbers has "$LAST" '1/3'
t watermark pdf 200 "${P[@]}" -F watermarkText=CONFIDENCIAL -F fontSize=30 -F rotation=45 -F opacity=0.5 && check watermark bash -c "pdftotext -raw '$LAST' - | tr -d '\\n ' | grep -q CONFIDENCIAL"
t crop-pdf pdf 200 "${P[@]}" -F x=0 -F y=400 -F width=595 -F height=442
t sign-pdf pdf 200 "${P[@]}" -F "imageFile=@$FX/sample.png" -F x=50 -F y=50
t protect-pdf pdf 200 "${P[@]}" -F password=1234 && { cp "$LAST" "$OUT/locked.pdf"; check protect-pdf bash -c "! pdftotext '$OUT/locked.pdf' - >/dev/null 2>&1"; }
t unlock-pdf pdf 200 -F "fileInput=@$OUT/locked.pdf" -F password=1234 && check unlock-pdf has "$LAST" iloveyoupdf
t unlock-pdf json 502 -F "fileInput=@$OUT/locked.pdf" -F password=errada && check unlock-pdf grep -q bad_type "$LAST"
t redact-pdf pdf 200 "${P[@]}" -F listOfText=teste@example.com && check redact-pdf bash -c "! pdftotext '$LAST' - | grep -q 'teste@example.com'"
# synthetic PDF with JavaScript, an attachment (also in /AF), an external link, Info and XMP metadata
t sanitize-pdf pdf 200 -F "fileInput=@$FX/sanitize-dirty.pdf" -F removeJavaScript=true -F removeEmbeddedFiles=true -F removeLinks=true -F removeMetadata=true -F removeXMPMetadata=true \
  && check sanitize-pdf bash -c "test \"\$(pdfinfo '$LAST' | awk '/^Pages:/{print \$2}')\" = 1 && ! grep -aqE '/JavaScript|/EmbeddedFile|anexo\\.txt|example\\.com|Fulano' '$LAST'"
# Errors from the proxy itself
t compress-pdf json 400 -F optimizeLevel=5 && check compress-pdf grep -q no_file "$LAST"
t not-a-tool json 404 "${P[@]}"

echo; echo "passed: $pass  failed: $fail ${failed[*]:-}"
[[ $fail == 0 ]]
