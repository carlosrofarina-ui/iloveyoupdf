#!/bin/bash
# Lighthouse 12 (mobile e desktop), mediana de N execuções por página, alternando os alvos para que
# a carga da máquina afete todos igualmente. Metodologia em docs/performance.md.
# Uso: bash scripts/perf-lighthouse.sh <saída> <runs> <rótulo>=<base> [<rótulo>=<base> ...]
#   ex.: bash scripts/perf-lighthouse.sh /tmp/lh 3 antes=http://127.0.0.1:3080 depois=http://127.0.0.1:3999
# Precisa de um Chromium (CHROME_PATH; por padrão o do Playwright).
set -u
OUT=$1; RUNS=$2; shift 2
mkdir -p "$OUT"
export CHROME_PATH=${CHROME_PATH:-$(ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome | tail -1)}
PAGES=${PAGES:-"pt-BR pt-BR/remove-pages pt-BR/merge-pdf pt-BR/compress-pdf pt-BR/pdf-forms"}
for p in $PAGES; do
  n=$(echo "$p" | tr / _)
  for f in mobile desktop; do
    extra=""; [ $f = desktop ] && extra="--preset=desktop"
    for r in $(seq 1 "$RUNS"); do
      for target in "$@"; do
        label=${target%%=*}; base=${target#*=}
        npx -y lighthouse@12 "$base/$p" $extra --quiet --chrome-flags="--headless=new --no-sandbox" \
          --only-categories=performance,accessibility --output=json --output-path="$OUT/$label-$n-$f-$r.json" >/dev/null 2>&1
      done
    done
    for target in "$@"; do
      label=${target%%=*}
      node "$(dirname "$0")/perf-lh-summary.mjs" "$label" "$p" "$f" "$OUT"/"$label-$n-$f"-*.json
    done
  done
done
