# Infra do iloveyoupdf

Tudo roda em Docker Compose (`docker-compose.yml` na raiz). Serviços:

| Serviço | O quê | Rede/porta |
|---|---|---|
| `tessdata-init` | one-shot: garante idiomas de OCR `eng por spa` no volume de tessdata | interna |
| `stirling` | motor PDF ([Stirling-PDF](https://github.com/Stirling-Tools/Stirling-PDF)) | **só interna**, `http://stirling:8080` |
| `web` | site (pasta `web/`, dono: worker de UI) | host `0.0.0.0:3080` → `3000` |

## Escolha da imagem

`stirlingtools/stirling-pdf:latest` (variante **padrão**, 3.5.0 na verificação) — já traz LibreOffice
(Word/PPT/Excel↔PDF), Tesseract + OCRmyPDF, qpdf e Ghostscript. Descartadas: `latest-ultra-lite`
(sem LibreOffice/OCR) e `latest-fat` (fontes extras, imagem maior, sem ganho para pt/es/en).
A imagem só inclui os dados de OCR `eng por deu fra chi_sim`; o `tessdata-init` baixa `spa`
(tessdata_fast) para o volume `stirling-tessdata` na primeira subida. Para fixar versão, use
`STIRLING_IMAGE=stirlingtools/stirling-pdf:3.5.0` no `.env`.

Segurança: `SECURITY_ENABLELOGIN=false`, `DISABLE_ADDITIONAL_FEATURES=true`. O Stirling não publica porta;
só o `web` (mesma rede) o acessa. **Nunca** adicione `ports:` ao `stirling`.

Recursos: `mem_limit` 2.5 GB, 3 CPUs, JVM com `MaxRAMPercentage=50`. Medido em repouso/após o smoke test: ~1.0 GiB.

## Subir

```sh
cp .env.example .env          # opcional, tudo tem default
docker compose up -d          # tudo (stirling + web)
docker compose up -d stirling # só o motor
docker compose ps             # stirling deve ficar "healthy" (~1 min)
scripts/smoke-api.sh          # testa todas as ferramentas; sai != 0 se algo falhar
```

Fixtures de teste (`tests/fixtures/`) são versionadas; para regenerar:
`docker run --rm -v "$PWD/tests/fixtures:/f" --entrypoint sh stirlingtools/stirling-pdf:latest /f/generate.sh`

## Atualizar

```sh
git pull
docker compose pull stirling           # nova imagem do Stirling
docker compose up -d --build           # recria o que mudou (web é rebuildado)
scripts/smoke-api.sh                   # confirma que a API não mudou
docker image prune -f
```

Se uma versão nova quebrar endpoints, volte fixando `STIRLING_IMAGE` na tag anterior no `.env`.

## Backup

Estado persistente = volumes nomeados (o resto é imagem/código):

- `iloveyoupdf_stirling-config` (`/configs`: settings.yml, banco interno) — **importante**
- `iloveyoupdf_stirling-tessdata` — recriável (o init rebaixa)
- `iloveyoupdf_stirling-logs` — opcional

```sh
mkdir -p backup
for v in stirling-config stirling-tessdata; do
  docker run --rm -v iloveyoupdf_$v:/v:ro -v "$PWD/backup:/b" busybox tar czf /b/$v.tgz -C /v .
done
cp .env backup/ 2>/dev/null || true
```

## Migrar para outra VPS

1. Na nova VPS: instalar Docker + plugin compose; `git clone` do repo.
2. Copiar `backup/` (scp/rsync) e restaurar antes de subir:
   ```sh
   for v in stirling-config stirling-tessdata; do
     docker volume create iloveyoupdf_$v
     docker run --rm -v iloveyoupdf_$v:/v -v "$PWD/backup:/b" busybox tar xzf /b/$v.tgz -C /v
   done
   cp backup/.env .env
   docker compose up -d && scripts/smoke-api.sh
   ```
3. Apontar o DNS para o novo IP e desligar a VPS antiga.

## Domínio + HTTPS (futuro — só documentado)

Colocar um proxy reverso na frente do `web` e fechar a 3080 para fora. Exemplo com **Caddy**
(HTTPS automático via Let's Encrypt), adicionando ao compose:

```yaml
  caddy:
    image: caddy:2
    ports: ["80:80", "443:443"]
    volumes:
      - ./infra/Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
    networks: [internal]
    restart: unless-stopped
# volumes: caddy-data:
```

`infra/Caddyfile`:

```
iloveyoupdf.exemplo.com {
    encode gzip
    request_body { max_size 100MB }
    reverse_proxy web:3000
}
```

Depois trocar o `web` para `127.0.0.1:3080:3000` (ou remover `ports`). Com **Traefik** o equivalente é
usar labels `traefik.http.routers.web.rule=Host(...)` + `certresolver` no serviço `web`.
Portas 80/443 precisam estar livres no host (hoje não estão em uso pelo projeto).
