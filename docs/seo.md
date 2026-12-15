# SEO do site iloveyoupdf

Guia para o dono do site: o que foi feito, como cadastrar o domínio nos buscadores e o que conferir quando o domínio `iloveyoupdf.org` entrar no ar.

## O que foi feito

| Item | Onde |
|---|---|
| **URL base configurável**: a variável `SITE_URL` (padrão `https://iloveyoupdf.org`) monta canonical, hreflang, sitemap, robots e Open Graph | `web/src/lib/seo.ts` |
| **noindex por IP**: quando o site é acessado por IP (ex.: `http://38.49.216.109:3080`), toda página responde com `X-Robots-Tag: noindex, nofollow`. Para forçar noindex também em outro domínio (ex.: homologação), use `SEO_NOINDEX=1` | `web/src/middleware.ts` |
| **Metadados por página e idioma**: title (até 60 caracteres, nome da ferramenta + marca), description (até 155), canonical, hreflang dos 30 idiomas + `x-default` (pt-BR), Open Graph e Twitter Card | `web/src/lib/meta.ts`, `generateMetadata` das páginas |
| **Textos de SEO traduzidos** para os 30 idiomas | `web/messages/seo/<idioma>.json` (chaves `seo.*`) |
| **Imagens Open Graph** dinâmicas (1200×630) com a marca e o nome da ferramenta | `web/src/app/[locale]/opengraph-image.tsx`, `web/src/app/[locale]/[tool]/opengraph-image.tsx` |
| **sitemap.xml** com todas as ferramentas × 30 idiomas (+ início, sobre, privacidade, termos) e alternates hreflang. Passando de 50 mil URLs, vira automaticamente um índice (`/sitemaps/0.xml`, `/sitemaps/1.xml`…) | `web/src/lib/sitemap.ts`, `web/src/app/sitemap.xml/route.ts` |
| **robots.txt**: bloqueia `/api/`, arquivos, pedidos de assinatura, links `/s/` e `/send/`, login, cadastro e recuperação de senha; aponta o sitemap | `web/src/app/robots.ts` |
| **Dados estruturados (JSON-LD)**: Organization, WebSite (com busca `?q=`) e MobileApplication (app Android) na home; WebApplication (gratuito, com categoria), HowTo (3 passos), FAQPage (4 perguntas) e BreadcrumbList em cada ferramenta | `web/src/lib/structured.ts` |
| **Conteúdo indexável** abaixo da área de uso de cada ferramenta: introdução, "Como usar" em 3 passos, benefícios, perguntas frequentes e links para 6 ferramentas relacionadas. Um único H1 por página | `web/src/components/ToolSeo.tsx` |
| **Técnico**: `lang`/`dir` por idioma (árabe e hebraico em RTL), 404 com status 404, `manifest.webmanifest` com ícones 192/512/maskable, `theme-color` claro/escuro, metadados sempre no `<head>` | `web/src/app/manifest.ts`, `web/next.config.ts` |

Não há URLs antigas renomeadas no histórico do site, portanto não foi preciso criar redirects 301.

**Imagens OG em idiomas de escrita não latina** (árabe, hebraico, russo, chinês, japonês etc.): a fonte embutida do gerador de imagens só cobre o alfabeto latino, então nesses idiomas a imagem mostra o nome da ferramenta em inglês. O título e a descrição da página continuam no idioma.

## Configuração no servidor

No `docker compose` (ou `.env`) do site:

```env
SITE_URL=https://iloveyoupdf.org
```

Atenção: a home e as páginas estáticas são geradas no `build`. Se `SITE_URL` mudar, **refaça o build** da imagem (passe a variável no build, ex.: `docker build --build-arg` ou `ENV` no Dockerfile) para que canonical e hreflang dessas páginas sigam o novo valor.

## Cadastrar o domínio no Google Search Console

1. Acesse <https://search.google.com/search-console> com a conta Google do projeto.
2. **Adicionar propriedade → Domínio**, digite `iloveyoupdf.org`.
3. O Google mostra um registro **TXT** (`google-site-verification=...`). Crie esse registro TXT na zona DNS do domínio (no painel do registrador ou da Cloudflare) e clique em **Verificar**. Pode levar alguns minutos.
4. No menu **Sitemaps**, informe `sitemap.xml` e clique em **Enviar**. O status deve ficar "Processado".
5. Em **Inspeção de URL**, teste `https://iloveyoupdf.org/pt-BR` e uma ferramenta (ex.: `/pt-BR/merge-pdf`) e clique em **Solicitar indexação**.
6. Depois de alguns dias, confira **Páginas** (indexação), **Melhorias → Perguntas frequentes / Breadcrumbs** e **Experiência → Core Web Vitals**.

## Cadastrar no Bing Webmaster Tools

1. Acesse <https://www.bing.com/webmasters> e entre com uma conta Microsoft.
2. A forma mais rápida: **Importar do Google Search Console** (traz o site e o sitemap). Ou adicione `https://iloveyoupdf.org` manualmente e verifique por registro **CNAME/TXT** no DNS.
3. Em **Sitemaps**, envie `https://iloveyoupdf.org/sitemap.xml`.
4. Opcional: ative o **IndexNow** no painel para avisar o Bing (e Yandex) de páginas novas mais rápido.

## Checklist pós-domínio

- [ ] DNS de `iloveyoupdf.org` (e `www`) apontando para o servidor, com HTTPS válido.
- [ ] `www.iloveyoupdf.org` redireciona com **301** para `https://iloveyoupdf.org` (no proxy reverso).
- [ ] `http://` redireciona com **301** para `https://`.
- [ ] `SITE_URL=https://iloveyoupdf.org` configurado e imagem refeita.
- [ ] Acesso pelo IP continua com `X-Robots-Tag: noindex` (confira: `curl -sI http://38.49.216.109:3080/pt-BR | grep -i x-robots`). Pelo domínio **não** deve aparecer: `curl -sI https://iloveyoupdf.org/pt-BR | grep -i x-robots` sem saída.
- [ ] Ideal: o proxy redireciona o acesso por IP com 301 para o domínio.
- [ ] `https://iloveyoupdf.org/robots.txt` e `https://iloveyoupdf.org/sitemap.xml` abrem e mostram o domínio certo.
- [ ] `https://iloveyoupdf.org/.well-known/assetlinks.json` responde 200 (App Links do app Android).
- [ ] Domínio verificado no Google Search Console e no Bing; sitemap enviado nos dois.
- [ ] Teste de pesquisa aprimorada (<https://search.google.com/test/rich-results>) em uma ferramenta: deve achar FAQ, Breadcrumb e Software App sem erros.
- [ ] Prévia de compartilhamento (WhatsApp, LinkedIn: <https://www.linkedin.com/post-inspector/>) mostra a imagem com o nome da ferramenta.
- [ ] PageSpeed Insights (<https://pagespeed.web.dev>) no celular: Performance ≥ 90 e SEO 100.

## Como conferir localmente

```bash
cd web
npm test                      # inclui tests/seo.test.ts
curl -s localhost:3080/robots.txt
curl -s localhost:3080/sitemap.xml | head
curl -sI -H "Host: 38.49.216.109:3080" localhost:3080/pt-BR | grep -i x-robots
```
