# Site — pacote v3

## Novas ferramentas

| Ferramenta | Rota | Grupo | Onde roda |
|---|---|---|---|
| Remover páginas | `/<locale>/remove-pages` | Organizar | navegador (pdf-lib) |
| Extrair páginas | `/<locale>/extract-pages` | Organizar | navegador (pdf-lib); saída PDF único ou ZIP |
| PDF → Markdown | `/<locale>/pdf-to-markdown` | Converter de PDF | navegador (pdf.js + heurísticas) |

O endpoint `convert/pdf/markdown` do Stirling 3.5.0 foi testado e descartado: junta itens de lista, não gera tabelas e perde links.

## Celular → computador (relay)

No desktop (`pointer: fine`), a área de upload de todas as ferramentas e o Scanner mostram **“Usar meu celular”**. O fluxo:

1. O desktop cria uma sessão: `POST /api/relay` → `{ code, expiresAt, ttl }`. O código tem 10 caracteres aleatórios (`a-z2-9` sem ambíguos).
2. O QR aponta para `/<locale>/send/<code>`. No celular, essa página abre o Scanner (com o botão **Enviar para o computador**) e um envio de arquivo comum.
3. O celular envia `POST /api/relay/<code>` (multipart, campo `file`).
4. O desktop consulta `GET /api/relay/<code>` a cada 2 s e baixa cada arquivo uma vez em `GET /api/relay/<code>/<id>`. O arquivo some do servidor ao ser baixado.
5. Fechar o painel envia `DELETE`; sair da página envia `sendBeacon` com `?end=1`.

Limites (`src/lib/relay/store.ts`), só em memória do processo Next, nada vai para disco:

| | padrão | variável |
|---|---|---|
| validade da sessão | 15 min | — |
| tamanho por arquivo | `MAX_UPLOAD_MB` ou 50 MB | `RELAY_MAX_MB` |
| total em memória (todas as sessões) | 400 MB | `RELAY_TOTAL_MB` |
| arquivos por sessão | 20 | — |
| sessões simultâneas | 500 | — |
| tipos | PDF, JPEG, PNG, WebP, HEIC/HEIF, ZIP | — |

Erros: 404 sessão inexistente/expirada, 413 arquivo grande, 400 arquivos demais, 415 tipo, 503 memória cheia.
Como o estado fica na memória, o relay supõe **uma única instância** do container `web` (é o caso hoje). Com várias réplicas seria preciso sticky session ou um armazenamento compartilhado.
O rate limit do Caddy já cobre `/api/*`.

## Idiomas

27 idiomas novos (total 30), com seletor pesquisável e suporte a RTL (`ar`, `he`). As traduções novas foram geradas por IA e precisam de revisão nativa; ver `web/README.md`.
