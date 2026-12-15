# Infra do iloveyoupdf

Tudo roda em Docker Compose (`docker-compose.yml` na raiz). Serviços:

| Serviço | O quê | Rede/porta |
|---|---|---|
| `tessdata-init` | one-shot: garante os idiomas de OCR (`OCR_LANGS`) no volume de tessdata | interna |
| `stirling` | motor PDF ([Stirling-PDF](https://github.com/Stirling-Tools/Stirling-PDF)) | **só interna**, `http://stirling:8080` |
| `web` | site (pasta `web/`, dono: worker de UI) | host `0.0.0.0:3080` → `3000` |
| `caddy` | proxy reverso HTTPS + limite por IP (**perfil `proxy`, desligado por padrão**) | host 80/443 |

## Escolha da imagem

`stirlingtools/stirling-pdf:3.5.0` (variante **padrão**, versão **fixa**) — traz LibreOffice
(Word/PPT/Excel↔PDF), Tesseract + OCRmyPDF, qpdf e Ghostscript. Descartadas: `-ultra-lite`
(sem LibreOffice/OCR) e `-fat` (imagem maior, sem ganho). A tag foi descoberta pelo digest da imagem
que rodava como `:latest` em produção: `sha256:f5a38801f2dd551c26d0089ee3ea48d86a565e3adb414cb31e974bc9562cb48a`,
label `org.opencontainers.image.version=3.5.0` (`docker pull ...:3.5.0` resolve ao mesmo digest).

## OCR: idiomas

`OCR_LANGS` (default no compose): `por eng spa fra deu ita nld rus ukr pol tur ara hin jpn kor chi_sim chi_tra`.
A imagem já traz `eng por deu fra chi_sim` (+`osd`); o `tessdata-init` baixa o resto do
[tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (os modelos menores) para o volume
`stirling-tessdata`, só se faltar (download atômico via `.tmp`). **Espaço medido: 24 MB → 57 MB (+33 MB)**.
Para adicionar um idioma: inclua o código tesseract em `OCR_LANGS` e `docker compose up -d tessdata-init`.
O smoke test faz OCR real em por/eng/spa, fra, deu e jpn (`tests/fixtures/scanned-*.pdf`, 300 dpi —
em 150 dpi o modelo jpn falha porque os caracteres ficam grandes demais).

## Atualizar o Stirling (versão fixa)

```sh
# 1. ver a versão nova: https://github.com/Stirling-Tools/Stirling-PDF/releases
docker pull stirlingtools/stirling-pdf:X.Y.Z
# 2. testar num projeto separado, sem porta pública
STIRLING_IMAGE=stirlingtools/stirling-pdf:X.Y.Z STIRLING_MEM_LIMIT=1536m docker compose -p ilyp-test up -d stirling
SMOKE_NETWORK=ilyp-test_internal STIRLING_IMAGE=stirlingtools/stirling-pdf:X.Y.Z scripts/smoke-api.sh
docker compose -p ilyp-test down -v
# 3. trocar 3.5.0 -> X.Y.Z em docker-compose.yml, .env.example e scripts/smoke-api.sh; abrir PR
# 4. em produção, após o merge
git pull && docker compose up -d stirling && scripts/smoke-api.sh
docker image rm stirlingtools/stirling-pdf:3.5.0   # libera ~3.5 GB
```

Rollback: voltar a tag anterior (ou `STIRLING_IMAGE=...` no `.env`) e `docker compose up -d stirling`.

## Higiene de disco

- Logs do Docker: todos os serviços usam `json-file` com `max-size=10m`, `max-file=3`
  (`LOG_MAX_SIZE`/`LOG_MAX_FILE`) — no máx. 30 MB por container. Vale ao recriar o container.
- Temporários do Stirling (`/tmp/stirling-pdf`): limpeza interna a cada 15 min de arquivos com mais de 2 h
  (`STIRLING_TMP_CLEANUP_MIN`, `STIRLING_TMP_MAX_AGE_HOURS`) e na inicialização.
- `scripts/disk-report.sh`: mostra disco do host, imagens, volumes, logs/camada de cada container,
  temporários do Stirling e `docker system df`.
- Imagens antigas: `docker image prune -f` após atualizar. Build cache: `docker builder prune -f`.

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
`docker run --rm -v "$PWD/tests/fixtures:/f" --entrypoint sh stirlingtools/stirling-pdf:3.5.0 /f/generate.sh`

## Atualizar

```sh
git pull
docker compose up -d --build           # recria o que mudou (web é rebuildado; Stirling segue a tag fixa)
scripts/smoke-api.sh                   # confirma que a API não mudou
docker image prune -f
```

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

## Domínio + HTTPS (proxy Caddy, perfil `proxy`)

Arquivos: `infra/caddy/Dockerfile` (Caddy 2.10 + plugin [caddy-ratelimit](https://github.com/mholt/caddy-ratelimit),
compilado com `xcaddy`; imagem final ~144 MB, o builder é descartado) e `infra/caddy/Caddyfile`:

- `{$SITE_DOMAIN}` com HTTPS automático; `www.{$SITE_DOMAIN}` → 301 para o domínio principal.
- `encode zstd gzip`; `request_body max_size` = `PROXY_UPLOAD_MAX_SIZE` (105MB, acima dos 100 MB do Stirling).
- Headers: HSTS (1 ano), CSP (`'self'` + inline do Next.js, `blob:`/`wasm-unsafe-eval` para o pdf.js),
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY`, `Permissions-Policy`.
- **Limite por IP** em `/api/tools/*`: `RATE_LIMIT_EVENTS` chamadas por `RATE_LIMIT_WINDOW` (30/min) → `429`.

Validar: `docker compose --profile proxy build caddy && docker run --rm -e SITE_DOMAIN=iloveyoupdf.org
-v $PWD/infra/caddy/Caddyfile:/etc/caddy/Caddyfile:ro iloveyoupdf-caddy:2.10-ratelimit caddy validate --config /etc/caddy/Caddyfile`.
O build compila Go e precisa de ~3 GB livres temporariamente; depois `docker builder prune -af && docker rmi caddy:2.10-builder-alpine`.

> **Atenção (VPS atual):** as portas 80/443 do host já são usadas por um **Caddy do sistema**
> (v2.11.9, `caddy.service`, já com o plugin `rate_limit`). Por isso:
> - **Recomendado — Caddy do sistema:** não suba o perfil `proxy`. Adicione o site block
>   `infra/caddy/host-site.caddy` (mesmos headers, compressão, limite de upload e 30 req/min por IP em
>   `/api/tools/*`) ao `/etc/caddy/Caddyfile`, apontando para `127.0.0.1:3080`.
>   Validado: `caddy validate --config infra/caddy/host-site.caddy --adapter caddyfile` → `Valid configuration`.
> - **Alternativa — perfil `proxy` do compose:** para uma VPS dedicada (ou após migrar os sites do Caddy do sistema).

### Passo a passo quando o domínio for apontado (recomendado: Caddy do sistema)

1. DNS: registro **A** de `iloveyoupdf.org` e `www.iloveyoupdf.org` → `38.49.216.109`. Conferir: `dig +short iloveyoupdf.org`.
2. Copiar o bloco: `sudo cp infra/caddy/host-site.caddy /etc/caddy/iloveyoupdf.caddy` e adicionar
   `import /etc/caddy/iloveyoupdf.caddy` ao final de `/etc/caddy/Caddyfile`.
3. `sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy`; acompanhar o certificado em
   `journalctl -u caddy -f` (`certificate obtained successfully`).
4. Testar: `curl -I https://iloveyoupdf.org` (HSTS/CSP) e `curl -I https://www.iloveyoupdf.org` (301).
5. Fechar a 3080 pública: `WEB_BIND=127.0.0.1` no `.env` e `docker compose up -d web`
   (o Caddy do sistema acessa `127.0.0.1:3080`). O Docker ignora o `ufw` para portas publicadas, por isso o bind em loopback.

### Alternativa: perfil `proxy` do compose

1. DNS como acima; liberar 80/443 (parar/migrar o Caddy do sistema) e no firewall (`ufw allow 80,443/tcp; ufw allow 443/udp`).
2. `SITE_DOMAIN=iloveyoupdf.org docker compose --profile proxy up -d`; certificado em `docker compose logs -f caddy`.
3. Testes do passo 4 acima; fechar a 3080 com `WEB_BIND=127.0.0.1` e `docker compose up -d web`
   (o Caddy do compose fala com o `web` pela rede interna).

## Tradução (LibreTranslate)

Serviço `libretranslate` (`libretranslate/libretranslate:v1.10.0`, imagem ~960 MB), sem portas, só na rede `internal`.
- Idiomas: `LT_LOAD_ONLY=pt,en,es`. Os modelos (~725 MB) são baixados no **primeiro** start para o volume `lt-models`
  (precisa de internet; leva ~1–3 min). Depois `LT_UPDATE_MODELS=false` evita downloads.
- Memória: `mem_limit` 1200m (`LT_MEM_LIMIT`); medido ~300 MB parado, ~400–600 MB traduzindo.
- O `web` usa `LIBRETRANSLATE_URL=http://libretranslate:5000`. Se o serviço estiver fora, as rotas respondem `503 unavailable`.
- Endpoints: ver `docs/api-tools.md` ("Endpoints próprios do web").
- Acrescentar idiomas: inclua o código em `LT_LOAD_ONLY` e em `TRANSLATE_LANGS` (`web/src/lib/translate/libre.ts`); cada par custa ~100–150 MB de disco.

### Teste isolado (sem portas públicas)

```sh
docker compose -p ilyp-test -f docker-compose.yml -f infra/compose.test.yml up -d --build --no-deps libretranslate web
WEB=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' ilyp-test-web-1)
(cd web && BASE_URL=http://$WEB:3000 npx playwright test e2e/translate.spec.ts)
docker compose -p ilyp-test -f docker-compose.yml -f infra/compose.test.yml down -v
```
## Contas, "Meus arquivos" e pedidos de assinatura

Serviços: `postgres` (16-alpine, `mem_limit` 256m, volume `pg-data`, só rede interna) e `pg-backup`.
O `web` grava os arquivos dos usuários no volume `user-data` (`/data`).

**Ligar** (no `.env`):
1. `POSTGRES_PASSWORD=<senha forte>` **antes** do 1º start. Trocar depois exige `ALTER USER` no banco.
2. `AUTH_SECRET=$(openssl rand -base64 32)` e `AUTH_URL=https://iloveyoupdf.org`. Atrás de HTTPS os cookies saem `Secure`/`__Secure-`.
3. `docker compose up -d`. As migrações (Drizzle, `web/drizzle/`) rodam sozinhas no start do `web`.

**Desligar**: `DATABASE_URL=` (vazio). O site volta a funcionar sem login e sem guardar nada.

- Login com **e-mail + senha** (bcrypt custo 11). Sessão JWT de 30 dias em cookie httpOnly.
- Limite de tentativas: 5 por e-mail+IP e 30 por IP a cada 15 min; cadastro limitado a `SIGNUP_MAX_PER_HOUR` por IP.
  Os contadores ficam em memória (um container `web`).
- CSRF: as rotas do Auth.js usam token próprio. As rotas `/api/history`, `/api/sign-requests`, `/api/sign/*` e `/api/cloud/*` recusam POST/PATCH/DELETE de outra origem (`Origin`/`Sec-Fetch-Site`).
- **E-mail (SMTP)**: com `SMTP_HOST`/`SMTP_FROM` no `.env` ligam a verificação de e-mail (link de 24 h; a conta funciona
  antes, com um aviso), "Esqueci minha senha" (link de 1 h, uso único) e o envio do pedido de assinatura por e-mail.
  Tokens ficam só como SHA-256 na tabela `auth_tokens`. Limites: `MAIL_MAX_PER_USER_HOUR`, `MAIL_MAX_PER_IP_HOUR`, 5/h por destinatário.
  Passo a passo (Brevo): [`docs/integracoes.md`](../docs/integracoes.md).
- **Google OAuth**: redirect `https://iloveyoupdf.org/api/auth/callback/google`, `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`.
  Vazio = botão escondido. Entra numa conta existente pelo e-mail **verificado pelo Google**. Ver `docs/integracoes.md`.

### Meus arquivos
- Só com login. O botão "Salvar no meu histórico" aparece no resultado das ferramentas. Sem login nada é gravado.
- Cota por usuário: `HISTORY_QUOTA_MB` (500). A busca procura no nome e no texto extraído (camada de texto/OCR do PDF; .txt/.md/.csv).
- Limpeza de órfãos no start e a cada 6 h: arquivos em disco sem registro e registros sem arquivo (com tolerância de 10 min).

### Google Drive / Dropbox (desligado sem credenciais)
"Salvar no Drive/Dropbox" e "Importar do Drive/Dropbox" aparecem em "Meus arquivos" e no resultado das ferramentas só quando
as credenciais existem. Tokens por usuário na tabela `cloud_tokens`, criptografados (AES-256-GCM, chave derivada do `AUTH_SECRET`;
trocar o `AUTH_SECRET` obriga todos a reconectar). "Desconectar" apaga e revoga o token.
Passo a passo completo: [`docs/integracoes.md`](../docs/integracoes.md). Depois de mudar o `.env`: `docker compose up -d web`.

### Pedir assinatura por link
O dono (logado) envia o PDF, marca os campos e recebe `https://…/<idioma>/s/<token>` (24 bytes aleatórios), válido por 1–30 dias.
Quem abre o link assina sem conta (nome digitado + desenho), e o link vale **uma vez**. O PDF final ganha uma página de auditoria
com nome, data/hora UTC, IP, navegador, SHA-256 do original e do documento assinado. O SHA-256 do arquivo final fica no banco (`final_sha256`).
Sem e-mail por enquanto: o dono copia o link. Arquivos em `/data/sign/<id>/`.

### Backup do banco
`pg-backup` roda `pg_dump | gzip` a cada `PG_BACKUP_INTERVAL_S` (86400) no volume `pg-backups` e apaga os dumps com mais de `PG_BACKUP_KEEP_DAYS` (7) dias.
```sh
docker compose exec pg-backup ls -lh /backups
# restaurar (banco vazio):
docker compose exec -T pg-backup sh -c 'gunzip -c /backups/ilyp-AAAAMMDDTHHMMSSZ.sql.gz | psql'
```
Os arquivos dos usuários (`user-data`) não entram no dump. Faça backup do volume junto (ver "Backup" acima).

## Escanear com o celular (scanner ao vivo)

O computador abre `/{locale}/scan-to-pdf` → **Escanear com o celular**: aparece um QR com
`/{locale}/live/{código}#{segredo}`. O celular (navegador ou app, Scanner → ícone do computador) envia
cada página por `POST /api/live/{código}/pages`; o computador recebe na hora por **Server-Sent Events**
(`GET /api/live/{código}/events`). Tudo fica **só na memória** do container `web` (sem disco, sem banco,
sem Redis): a página sai da memória quando o computador a baixa, e a sessão some ao encerrar, após
**15 min sem atividade do celular** ou **60 min no máximo**. Dois segredos de 256 bits (um do computador,
um do celular, no fragmento `#` da URL, que não chega aos logs). Limites: 100 páginas e 200 MB por
sessão, 15 MB por página, 1 GB no total, 200 sessões; 12 sessões novas por IP a cada 10 min e 120
envios por IP por minuto.

Variáveis opcionais do `web` (MB): `LIVE_PAGE_MB=15`, `LIVE_SESSION_MB=200`, `LIVE_TOTAL_MB=1024`.

**Proxy (obrigatório para o tempo real):** o SSE não pode ser comprimido nem bufferizado. Os dois
Caddyfiles (`caddy/Caddyfile` e `caddy/host-site.caddy`) já fazem isso:

```caddy
@comprimir not path /api/live/*/events
encode @comprimir zstd gzip
reverse_proxy /api/live/*/events 127.0.0.1:3080 {
	flush_interval -1
	transport http {
		read_timeout 0
	}
}
```

O servidor também manda `Cache-Control: no-store, no-transform`, `X-Accel-Buffering: no` e um
comentário `: ping` a cada 15 s (mantém a conexão viva em proxies com timeout ocioso). Acesso direto
em `http://IP:3080` (sem Caddy) já funciona. A sessão vive no processo: com mais de uma réplica do
`web`, o computador e o celular precisam cair na mesma (hoje há uma só).
