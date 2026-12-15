# iloveyoupdf para Android

App Android do iloveyoupdf. As ferramentas leves rodam no aparelho; as pesadas chamam a API do site
(`POST {base}/api/tools/<tool>`, multipart, a mesma rota que o site usa).

Baseado no **ClearPDF v5.2.1** de Chethan616 (MIT): veja `LICENSE`, `NOTICE`,
`THIRD_PARTY_NOTICES.md` e `docs/UPSTREAM_README_ClearPDF.md`. Usamos a tag v5.2.1 porque o
`main` atual do ClearPDF (agora "Artefact") depende de um motor em Rust compilado com NDK, o que
não cabe no VPS de build.

## O que roda onde

| No aparelho (código do ClearPDF) | No servidor (API do site) |
|---|---|
| Escanear, Abrir/ler PDF, Juntar, Dividir, Comprimir PDF, Proteger, Desbloquear, Imagem→PDF, Comprimir/redimensionar/converter imagem | Word/PowerPoint/Excel/HTML→PDF, PDF→Word/PowerPoint/Excel/JPG, OCR, PDF/A, Marca d'água, Números de página, Assinar, Redigir, Recortar, Reparar, Extrair texto, Comparar (o servidor extrai o texto e o app faz o diff), Organizar, Girar |

A lista de ferramentas (`app/src/main/java/com/iloveyoupdf/app/tools/ToolCatalog.kt`) espelha
`web/src/lib/tools.ts`, e um teste falha se as duas se desencontrarem. Os nomes e textos vêm de
`web/messages/*.json` via `scripts/gen_tool_strings.py` (rode-o de novo quando as mensagens do site
mudarem). Idiomas: pt-BR (padrão, `res/values`), es e en.

## Compilar

Requisitos: JDK 21 e Android SDK (platform 36, build-tools 36.1.0). Neste VPS o SDK está em
`/root/android-sdk`, e `local.properties` (que não vai para o git) aponta para ele:

```sh
echo "sdk.dir=/root/android-sdk" > android/local.properties
cd android
./gradlew lint test assembleRelease      # APK: app/build/outputs/apk/release/app-release.apk
```

`gradle.properties` está ajustado para uma máquina pequena: `-Xmx1536m`, daemon desligado e no
máximo 2 workers.

Testes:

- `./gradlew test`: testes unitários (cliente da API com MockWebServer, catálogo × site, diff) e
  screenshots Robolectric + Roborazzi, gravados em `docs/screenshots/`.
- `./gradlew :app:testDebugUnitTest -PliveApi=true --tests '*LiveApiTest*'`: chama a API de
  verdade (juntar, comprimir, Word→PDF, OCR) com os arquivos de `tests/fixtures/`.

## Assinatura

O build de release lê `/root/iloveyoupdf-keys/keystore.properties` (ou o arquivo apontado por
`ILOVEYOUPDF_KEYSTORE_PROPERTIES`). Ele fica **fora do repo** e nunca deve ser commitado:

```properties
storeFile=/root/iloveyoupdf-keys/iloveyoupdf-release.jks
storePassword=...
keyAlias=iloveyoupdf
keyPassword=...
```

Sem esse arquivo, o release é assinado com a chave de debug (o Gradle avisa). Guarde backup da
keystore: sem ela, nenhuma atualização futura instala por cima do app.

## Trocar a base URL da API

- No build: `./gradlew assembleRelease -PapiBaseUrl=https://seu-dominio` (vira
  `BuildConfig.API_BASE_URL`; o padrão é `http://38.49.216.109:3080`).
- No app: o ícone de servidor no topo da tela Ferramentas abre "Servidor das ferramentas", onde dá
  para trocar, testar e restaurar a URL.

**HTTP sem TLS:** `app/src/main/res/xml/network_security_config.xml` libera tráfego sem criptografia
**só** para `38.49.216.109`. Quando a API ganhar domínio com HTTPS, troque a URL padrão e remova o
`domain-config` desse arquivo.

## Enviar para o computador (relay do site)

A tela "Enviar para o computador" usa o **mesmo relay** do QR "celular → computador" do site, sem
nenhuma mudança no servidor: o app faz o que a página `/{locale}/send/{code}` faz no navegador.

- O PC cria a sessão (`POST /api/relay`) e mostra o QR com `https://<site>/<locale>/send/<código>`.
- O app lê o QR com o Google code scanner (`play-services-code-scanner`, sem permissão de câmera)
  ou aceita o link/código digitado, confere em qual servidor a sessão existe
  (`GET /api/relay/<código>`) e envia cada arquivo em `POST /api/relay/<código>` (multipart, campo
  `file`). Segurança inalterada: código aleatório de uma sessão, 15 min de validade, tipos/tamanho/
  quantidade checados no servidor (o app só espelha os limites para avisar antes).
- **CORS:** não é preciso: o app é cliente nativo (OkHttp), sem `Origin`/preflight.
- **Servidores:** o padrão é `https://iloveyoupdf.org` (alterável na própria tela), depois o servidor
  da API configurado em Ajustes e o de build (`BuildConfig.API_BASE_URL`, hoje
  `http://38.49.216.109:3080`, que já é o único host HTTP liberado em `network_security_config.xml`).
  Um link de QR só é seguido para esses servidores (e `www.iloveyoupdf.org`); HTTP só para
  `38.49.216.109`. Um código digitado é tentado em todos, na ordem.

## Assinaturas salvas

Até 3 assinaturas/rubricas ficam em `filesDir/signature_vault`, criptografadas com Jetpack Security
(`EncryptedFile`, AES-256-GCM, chave mestra no Android Keystore); nome e imagem não ficam em claro.
As de versões antigas (`filesDir/signatures/*.png`) são movidas para o cofre na primeira abertura de
"Assinar PDF" (enquanto houver espaço). Usadas em "Assinar PDF" e em "Formulários PDF" (Preencher e
Criar: a assinatura escolhida é desenhada no campo de assinatura).
