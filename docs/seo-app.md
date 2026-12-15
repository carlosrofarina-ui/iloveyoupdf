# SEO do app Android (ASO + App Links)

Complementa `docs/seo.md` (SEO do site). Tudo aqui vale para o app `com.iloveyoupdf.app`.

## 1. Ficha da loja (fastlane)

```
android/fastlane/metadata/android/<locale>/
  title.txt               ≤ 30 caracteres
  short_description.txt   ≤ 80
  full_description.txt    ≤ 4000 (aceita <b>, <i>, <u>, •)
  changelogs/<versionCode>.txt   ≤ 500 (9 = 0.7.2)
  images/featureGraphic.png      1024×500
  images/phoneScreenshots/NN_*.png   1080×1920
```

Idiomas: `pt-BR` (padrão), `en-US`, `es-ES`: os mesmos que o app traz (`res/xml/locales_config.xml`).
`StoreListingTest` falha no CI se algum texto passar do limite ou faltar imagem.

Palavras-chave usadas de forma natural: escanear documento, scanner, juntar/mesclar PDF, dividir,
comprimir PDF, assinar PDF, OCR, Word para PDF, PDF para Word, JPG para PDF, editor de PDF,
proteger/desbloquear PDF, traduzir PDF. Textos próprios (não copiados de concorrentes).

### Capturas recomendadas (ordem da loja)

| # | Tela (Roborazzi) | Legenda pt-BR |
|---|---|---|
| 1 | `home_light` | Todas as ferramentas de PDF em um só app |
| 2 | `scanner_crop_corners_light` | Escaneie documentos com recorte automático |
| 3 | `sign_placing_light` | Assine PDFs no próprio celular |
| 4 | `tool_ocr_done_light` | OCR: transforme fotos em texto pesquisável |
| 5 | `share_pdf_light` | Junte, comprima e converta direto do compartilhar |
| 6 | `flows_list_dark` | Fluxos: várias ferramentas em sequência |
| 7 | `history_list_light` | Histórico e favoritos sempre à mão |

Legendas en/es estão em `android/scripts/store_graphics.py`. Os prints do app estão em pt-BR
(a suíte Roborazzi roda em pt-BR); quando houver prints em en/es, basta apontar o script para eles.

### Regerar as imagens

1. Baixe o artefato `reports` do último run verde do workflow Android
   (`gh run download <id> -n reports -D /tmp/reports`) ou rode `./gradlew :app:testDebugUnitTest`.
2. `python3 android/scripts/store_graphics.py /tmp/reports` (só Pillow; não compila nada).

### Publicar na Play Console

**Manual (primeira vez):** Play Console → app → *Presença na loja → Página principal da loja*.
Para cada idioma (*Gerenciar traduções → adicionar* en-US e es-ES), cole `title.txt`,
`short_description.txt` e `full_description.txt`; envie `featureGraphic.png` e os
`phoneScreenshots`. O ícone 512×512 vem de `brand/icone-apk.jpg`. Em *Versões → Produção (ou Teste
interno) → Criar versão*, envie o AAB/APK e cole `changelogs/<versionCode>.txt` em cada idioma.

**Automático (fastlane supply):** com uma conta de serviço da Play Console (JSON, guardar como
secret, nunca no repo):

```sh
cd android
fastlane supply --package_name com.iloveyoupdf.app --json_key /caminho/play.json \
  --metadata_path fastlane/metadata/android --skip_upload_apk --skip_upload_aab
```

Envia só textos e imagens; o binário continua saindo do GitHub Actions.

## 2. Android App Links

`https://iloveyoupdf.org/<locale>/<ferramenta>` abre a ferramenta direto no app.

- `AndroidManifest.xml`: intent-filter `android:autoVerify="true"`, hosts `iloveyoupdf.org` e
  `www.iloveyoupdf.org`, um `pathPattern="/.*/<id>"` por ferramenta do `ToolCatalog` (outras
  páginas do site, como login e arquivos, continuam no navegador).
  `AppLinkRouterTest` falha se uma ferramenta nova ficar sem o caminho no manifesto.
- `com.iloveyoupdf.app.links.AppLinkRouter`: URL → rota de navegação (mesma regra da aba
  Ferramentas: tela local ou `remote_tool/<id>`) + idioma. `pt*`→pt-BR, `es*`→es, `en*`→en;
  outros idiomas do site (fr, de…) mantêm o idioma atual do app. Ferramenta desconhecida → início.
- `web/public/.well-known/assetlinks.json`: pacote + SHA-256 do certificado de release
  (`38:5E:BD:…:91:A8`, de `keytool -list` no keystore de release). O middleware do site ignora
  caminhos com ponto, então o arquivo é servido estático.

**Play App Signing:** se o app for publicado com a assinatura gerenciada pelo Google, a Play
reassina o APK com outra chave. Copie o SHA-256 de *Configuração → Integridade do app → Chave de
assinatura do app* e **adicione** à lista `sha256_cert_fingerprints` (mantenha o atual para APKs do
GitHub Releases).

Verificar depois do deploy do domínio:

```sh
curl -s https://iloveyoupdf.org/.well-known/assetlinks.json
adb shell pm verify-app-links --re-verify com.iloveyoupdf.app
adb shell pm get-app-links com.iloveyoupdf.app        # iloveyoupdf.org: verified
adb shell am start -a android.intent.action.VIEW -d https://iloveyoupdf.org/en/compress-pdf
```

Ou a ferramenta oficial: `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://iloveyoupdf.org&relation=delegate_permission/common.handle_all_urls`.

## 3. Indexação no aparelho

- Atalhos estáticos (`res/xml/shortcuts.xml`, toque longo no ícone): Escanear, Juntar PDFs,
  Comprimir, Assinar PDF, Abrir PDF; rótulos curtos/longos em pt-BR/en/es. Corrigido o
  `targetPackage` (era o pacote do upstream e os atalhos não abriam).
- `android:label` explícito: `MainActivity` = nome do app (lançador), `DocumentActivity` =
  "Documento" (Recentes troca pelo nome do arquivo), filtro de App Links = "Abrir ferramenta no
  iloveyoupdf" (diálogo "abrir com").
