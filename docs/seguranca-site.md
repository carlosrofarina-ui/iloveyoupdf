# Revisão de segurança: site, API e infraestrutura

Data: 2026-12-16. Escopo: `web/` (Next.js 15, rotas `/api/*`), `docker-compose.yml`, `infra/caddy/`, VPS de produção
(apenas leitura de configuração e cabeçalhos). Testes ativos só contra uma pilha local descartável (Next + Stirling 3.5.0 +
Postgres 16 + Mailpit em portas de loopback). Nenhum valor de segredo aparece neste documento.

Severidade: **Alta** = explorável hoje pela internet com impacto real; **Média** = explorável com condições ou impacto
limitado; **Baixa** = endurecimento.

## Achados e correções

| # | Achado | Sev. | Evidência | Correção / ação |
|---|--------|------|-----------|-----------------|
| 1 | `pdfjs-dist` 5.7.284: execução de JavaScript ao abrir PDF malicioso (GHSA-hq66-cqwq-w95j). Usado no navegador (editor, assinatura, formulários) e no servidor (Traduzir PDF, busca em "Meus arquivos"). | Alta | `npm audit --omit=dev` | Atualizado para 6.5.438; `PDFDocumentProxy.destroy()` (removido no v6) trocado por `loadingTask.destroy()` (`PageTool.tsx`, `invoice/browser.ts`, `markdown/extract.ts`). Neste PR. |
| 2 | `nodemailer` 7.0.13: 20 avisos (injeção SMTP/CRLF, desvio de `disableFileAccess`, DoS no addressparser…). | Alta | `npm audit --omit=dev` | Atualizado para 10.6.7 (+ `overrides` para `next-auth`/`@auth/core`). E2E de e-mail (Mailpit) 3/3. Neste PR. |
| 3 | `postcss` < 8.5.23 embutido no `next` (XSS no stringify, leitura de `.map`). Só em build. | Baixa | `npm audit` | `overrides.next.postcss = ^8.5.34`; `next` 15.5.29 → 15.5.31. `npm audit --omit=dev`: 0 vulnerabilidades. Neste PR. |
| 4 | Rate limit burlável: `clientIp()` usava o **primeiro** IP do `X-Forwarded-For`, que o cliente controla. O Next só preenche esse cabeçalho quando ele não existe (`base-server.js`: `req.headers['x-forwarded-for'] ??= socket.remoteAddress`) e a :3080 está aberta na internet. Um IP falso por requisição anulava os limites de login, cadastro, reset, assinatura por link e scanner. | Alta | `security.ts:41` (antes), `live/store.ts:207` (antes); `ss -ltnp` → `0.0.0.0:3080` | `clientIp()` agora usa o **último** endereço (o que o proxy anexou); o scanner reaproveita a mesma função. Novo limite de login **por e-mail independente de IP** (`LOGIN_MAX_PER_EMAIL`, 20/15 min) — força bruta fica limitada mesmo com IP forjado. Testes em `tests/security-hardening.test.ts`. Ação de host pendente: item P1. |
| 5 | Sem cabeçalhos de segurança: produção responde sem CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (só o Caddy do perfil `proxy` os teria, e ele não está em uso). Clickjacking possível. | Média | `curl -sI http://<vps>:3080/pt-BR` → nenhum desses cabeçalhos | `web/src/lib/security/headers.ts` + `next.config.ts`: CSP (`frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, sem `unsafe-eval` em produção, origens Google só para o Drive Picker), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy: camera=(self)`, COOP. Conferido com `curl -sI` no servidor local. Neste PR. |
| 6 | DoS de memória: rotas de upload liam o corpo inteiro (`formData()`/`arrayBuffer()`) e só checavam `Content-Length` se presente; um corpo `Transfer-Encoding: chunked` sem tamanho era bufferizado sem limite (proxy de ferramentas, tradução, relay, scanner, Meus arquivos, assinatura, exportação para nuvem, JSON das contas). | Média | `proxy.ts:46` (antes), `relay/[code]/route.ts:20` (antes), `live/[code]/pages/route.ts:9` (antes) | `bodyTooLarge()` antes de ler: 411 sem tamanho declarado em corpo streamado, 413 acima do limite. Aplicado em `withUser` (todas as rotas autenticadas), proxy, tradução, relay, scanner, assinatura pública (5 MB) e rotas públicas de conta (64 KB). Verificado: `curl -H 'Transfer-Encoding: chunked' …/api/tools/compress-pdf` → `411 {"error":"length_required"}`. |
| 7 | Relay celular→computador sem rate limit na criação de sessão nem no upload: 500 POSTs esgotavam `MAX_SESSIONS` e derrubavam o recurso para todos. | Média | `api/relay/route.ts` (antes) | 12 sessões/10 min e 120 uploads/min por IP; zona `sessoes` nos Caddyfiles. Teste em `security-hardening.test.ts`. |
| 8 | Sessões (JWT, 30 dias) sobreviviam à troca de senha e à exclusão da conta: um cookie roubado continuava valendo. | Média | `auth.ts` callback `jwt` (antes) | Coluna `users.sessions_valid_after` (migração `0003`); o reset de senha a preenche e o callback `jwt` recusa tokens emitidos antes ou de usuário inexistente (erro de banco mantém a sessão). Teste em `tests/erase-db.test.ts`. |
| 9 | LGPD: não havia como excluir a conta, e a política de privacidade dizia "não guardamos seus arquivos" (falso com contas, Meus arquivos, histórico 90 dias, pedidos de assinatura com IP do signatário, tokens de nuvem, backups 7 dias). | Média | `messages/*.json` `pages.privacy`; nenhuma rota de exclusão | `DELETE /api/account/me` (senha, ou e-mail para conta só Google; CSRF; 10 tentativas/15 min): revoga Drive/Dropbox, apaga arquivos em disco e no banco (cascata). UI "Excluir minha conta" no fim de Meus arquivos (claro/escuro, pt-BR/es/en). Política reescrita (overlay `messages/security/`; os demais 27 idiomas recebem o texto em inglês até tradução). Playwright `accounts.spec.ts` + `erase-db.test.ts`. |
| 10 | Resultado do Stirling repassado com o `Content-Type`/`Content-Disposition` dele (um `inline` HTML/SVG seria renderizado na nossa origem) e sem `nosniff`. | Baixa | `proxy.ts:70-72` (antes) | `attachment()`: sempre `attachment` (mantém o nome do arquivo, recusa CR/LF) + `nosniff`. Teste no proxy. |
| 11 | Caddyfiles enviavam uma CSP própria; somada à do site, o navegador aplicaria as duas (a do Caddy bloquearia o Drive Picker). Rate limit só em `/api/tools/*`. | Baixa | `infra/caddy/Caddyfile`, `host-site.caddy` | Cabeçalhos de navegador ficam só no site; Caddy mantém HSTS e `-Server`. Novas zonas `contas` (POST login/conta/assinatura: 30/5 min) e `sessoes` (relay/live: 20/10 min). `caddy validate` OK nos dois. |
| 12 | Container `web` sem limite de memória (relay + scanner guardam até ~1,4 GB em RAM). | Baixa | `docker inspect` → `mem=0` | `mem_limit: ${WEB_MEM_LIMIT:-2048m}` no compose. Vale no próximo `docker compose up -d web`. |

### Ações pendentes no host (não aplicadas por mim)

| # | Ação | Sev. | Passo exato |
|---|------|------|-------------|
| P1 | A :3080 do site está exposta direto na internet (HTTP, sem TLS). Enquanto for assim, o IP de rate limit ainda pode ser forjado por quem fala direto com a porta (o limite por e-mail do item 4 cobre o login). | Alta | Quando o DNS de `iloveyoupdf.org` apontar: incluir `infra/caddy/host-site.caddy` no `/etc/caddy/Caddyfile`, `sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy`; depois, em `/root/iloveyoupdf/.env`, `WEB_BIND=127.0.0.1` e `docker compose up -d web`. Regras do iptables (cadeia `PUB-CLOSE`) **não** protegem portas publicadas pelo Docker (o tráfego passa pela FORWARD/`DOCKER-USER`, que está vazia). |
| P2 | `AUTH_URL` usa `http://` → cookies de sessão sem `Secure`/`__Secure-`. | Média | Com o HTTPS no ar: `AUTH_URL=https://iloveyoupdf.org` no `.env` e `docker compose up -d web`. HSTS já sai do `host-site.caddy`. |
| P3 | Backups do Postgres em gzip sem criptografia (`-rw-r--r--` root dentro do volume `iloveyoupdf_pg-backups`; o diretório do volume é só root). Retenção 7 dias OK. | Baixa | Se forem copiados para fora da VPS, cifrar antes (ex.: `age -r <chave-pública>` no loop do `pg-backup`). |
| P4 | Stirling roda como root dentro do container (`id -u` = 0). Só fala com a rede interna. | Baixa | Avaliar `user:` não-root/`PUID` quando a imagem suportar sem quebrar o OCR; acompanhar avisos da 3.5.x. |
| P5 | Firewall do host: `ufw` inativo; INPUT tem só a cadeia `PUB-CLOSE` (DROP em algumas portas). | Info | Nenhuma ação minha. Recomendo, depois de P1, regra em `DOCKER-USER` liberando só 80/443 externamente. |

## Verificado e OK

- **Senhas**: bcrypt custo 11; política 8–128 com letra e dígito; e-mail desconhecido leva o mesmo tempo (hash fictício) — `users.ts`, `security.ts`.
- **Tokens de verificação/reset**: 256 bits (`randomBytes(32)`), só o SHA-256 no banco, expiram (24 h / 1 h), uso único atômico (`UPDATE … WHERE used_at IS NULL RETURNING`), emitir um novo invalida os anteriores — `email.ts`.
- **Enumeração**: "esqueci a senha" responde sempre 200; limites por destinatário/IP/usuário no envio (`allowMail`). O cadastro responde 409 para e-mail já usado (aceito pelo produto; limitado por IP).
- **CSRF**: rotas próprias exigem `Origin`/`Sec-Fetch-Site` do mesmo site em métodos que mudam estado (`sameOrigin` em `withUser` e nas rotas públicas); Auth.js usa token CSRF próprio. Teste novo: `DELETE /api/account/me` com `Origin: https://evil.example` → 403.
- **IDOR**: toda leitura/alteração de `files`, `folders`, `operations`, `sign_requests` e `cloud_tokens` filtra pelo `userId` da sessão (`history.ts`, `operations.ts`, `signreq.ts`, `cloud.ts`); testes de isolamento entre usuários em `accounts-db.test.ts`.
- **Assinatura por link**: token de 192 bits, validade 1–30 dias, uso único (409 depois de assinado), só o PDF original enquanto pendente, 20 tentativas/15 min por IP, nome e PNG validados.
- **Scanner ao vivo**: dois segredos de 256 bits comparados em tempo constante; segredo do celular no fragmento da URL; sessões isoladas; limites por página/sessão/total e por IP; páginas saem da memória ao serem baixadas.
- **Relay**: código de ~49 bits, 15 min, 20 arquivos, tipos permitidos (PDF/imagem/zip), nomes saneados, download único, `attachment` + `nosniff`.
- **Proxy de ferramentas**: só ferramentas do catálogo (`getTool` → endpoint fixo; 404 `not-a-tool`), URL do Stirling vem do ambiente (sem SSRF por parâmetro), `select` restrito às opções, timeout de 300 s, saídas Office validadas. Temporários do Stirling apagados em ≤ 2 h; o site não grava temporários.
- **Nomes de arquivo**: `Content-Disposition` com `filename*=UTF-8''` + `encodeURIComponent`; nomes saneados (`/ \ controle`) antes de gravar; caminhos em disco só com segmentos `[\w-]` (`storage.ts`).
- **XSS**: React escapa tudo; os `dangerouslySetInnerHTML` são JSON-LD com `<` escapado, SVG do QR gerado no servidor, script de tema fixo e o preview de Markdown, que escapa todo texto e só aceita links `http(s):`/`mailto:` (`markdown/render.ts`).
- **Integrações**: OAuth com `state` aleatório em cookie HttpOnly/SameSite=Lax de 10 min; escopo Drive `drive.file`; tokens cifrados com AES-256-GCM (chave HKDF do `AUTH_SECRET`); desconectar apaga e revoga. Sem PKCE (cliente confidencial; aceitável).
- **SMTP**: destinatários validados, assunto/corpo de templates fixos; nodemailer atualizado.
- **Login Google**: só e-mail verificado pelo Google; vincular a conta não verificada apaga a senha de quem cadastrou antes.
- **Infra**: Stirling, LibreTranslate e Postgres sem portas publicadas (só rede `internal`); imagens com tags fixas (`stirling-pdf:3.5.0`, `libretranslate:v1.10.0`, `postgres:16-alpine`); web roda como `app` (não-root); logs com rotação (10 MB × 3); o site não loga corpos, tokens nem e-mails. `.env` com `chmod 600`, `POSTGRES_PASSWORD` e `AUTH_SECRET` com 64 caracteres.
- **Segredos no git**: busca em todo o histórico (`git log --all -p`) por chaves AWS/Google/GitHub/Slack/privadas e `*_PASSWORD=`/`*_SECRET=`: só exemplos de documentação (`GOCSPX-...`, `xsmtpsib-...sua-chave...`). Nenhum `.env`, `.jks`, `.keystore`, `.pem` ou `key.properties` já foi commitado; `.gitignore` cobre todos.

## Verificações deste PR

- `npm audit --omit=dev`: 0 vulnerabilidades.
- `eslint .` e `tsc --noEmit`: sem erros.
- `vitest run`: 467 testes passando (30 pulados sem Postgres); com Postgres local, os testes de banco (`erase-db`, `accounts-db`, `integrations-db`, `operations-db`, `sign-history`) passam.
- `next build`: OK.
- `bash web/scripts/e2e-tools.sh` contra a pilha local: **30/30**.
- Playwright contra a pilha local: contas, histórico, ferramentas, assinatura, scanner, scanner ao vivo, editor, formulários, notas, fluxos, v3, modos de scan, redesign e e-mail passam, inclusive o teste novo de exclusão de conta. Falham só os testes de "overflow horizontal" no celular (edit, flows, forms, redesign, scan-modes), que **também falham na produção atual** (`main`, sem este PR); não têm relação com segurança. `translate.spec.ts` não foi rodado (precisa do LibreTranslate).

## Baixas listadas, sem correção agora

- CSP com `'unsafe-inline'` em `script-src`: nonces obrigariam toda página a renderizar por requisição (perderia SSG/ISR). React escapa a saída; revisar quando valer o custo.
- O token do computador no scanner ao vivo vai na query `?h=` do EventSource (não aceita cabeçalhos): pode aparecer em logs de proxy. Vida curta (≤ 1 h) e só no computador que criou a sessão.
- O código do relay sozinho permite listar/baixar/encerrar a sessão (49 bits, 15 min, com rate limit) — aceitável para o uso.
- Após a exclusão da conta, os dados continuam nos backups diários até a rotação (7 dias) — informado na política.
