#!/usr/bin/env bash
# Mostra quanto disco o iloveyoupdf ocupa: imagens, volumes, logs dos containers e temporários.
# Uso: scripts/disk-report.sh   (PROJECT=ilyp-test scripts/disk-report.sh para outro projeto compose)
set -uo pipefail
P=${PROJECT:-iloveyoupdf}

echo "== Disco do host"
df -h / | tail -1

echo; echo "== Imagens"
docker image ls --format '{{.Repository}}:{{.Tag}}\t{{.Size}}' |
  grep -E "^(stirlingtools/stirling-pdf|${P}|iloveyoupdf-caddy|caddy)" || echo "(nenhuma)"

echo; echo "== Volumes (${P}_*)"
for v in $(docker volume ls -q --filter "name=^${P}_"); do
  mp=$(docker volume inspect -f '{{.Mountpoint}}' "$v")
  printf '%-36s %s\n' "$v" "$(du -sh "$mp" 2>/dev/null | cut -f1)"
done

echo; echo "== Containers: logs do Docker e camada gravável"
for c in $(docker ps -aq --filter "label=com.docker.compose.project=${P}"); do
  name=$(docker inspect -f '{{.Name}}' "$c" | tr -d /)
  log=$(docker inspect -f '{{.LogPath}}' "$c")
  logsz=$(du -ch "$log"* 2>/dev/null | tail -1 | cut -f1)
  rw=$(docker ps -a --size --filter "id=$c" --format '{{.Size}}')
  printf '%-32s logs=%-8s rw=%s\n' "$name" "${logsz:-0}" "$rw"
done

echo; echo "== Temporários do Stirling (/tmp dentro do container)"
docker exec "${P}-stirling-1" du -sh /tmp/stirling-pdf /tmp/stirling-files 2>/dev/null || echo "(stirling não está rodando)"

echo; echo "== Recuperável (docker system df)"
docker system df
