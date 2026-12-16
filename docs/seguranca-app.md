# Revisão de segurança do app Android (v0.9.0)

Revisão defensiva do app `com.iloveyoupdf.app` (código em `android/`). Não há segredos neste documento.
Severidades: **Alta**, **Média**, **Baixa**.

## Achados corrigidos neste PR

| # | Achado | Sev. | Evidência | Correção |
|---|--------|------|-----------|----------|
| 1 | Outro app podia mandar ao app (VIEW/SEND/SEND_MULTIPLE) uma URI que aponta para os **arquivos privados do próprio app**: `file:///data/data/com.iloveyoupdf.app/…` (cópias decifradas do cofre em `cache/`, assinaturas, bancos) ou `content://com.iloveyoupdf.app.provider/…` (o app tem acesso ao próprio provider). O app abria/copiava o arquivo e o usuário podia compartilhá-lo ou enviá-lo ao servidor. | Média | `AndroidManifest.xml` (filtros VIEW com `scheme="file"`/`content`, SEND/SEND_MULTIPLE); `MainActivity.kt` (`incomingPdfUri`, `isExternalDocument`, `ShareRouting.urisOf`) sem checar a origem. | `share/IncomingUriGuard.kt`: só `content`/`file`; recusa autoridades do próprio pacote e caminhos (canonizados, contra `../` e `/proc/self/root`) dentro de `dataDir`, `filesDir`, `cacheDir` etc. Aplicado em `MainActivity` e `ShareRouting.safeUrisOf`. Testes: `IncomingUriGuardTest`. |
| 2 | Backup/transferência incluía **assinaturas salvas** (`files/signature_vault/`, cifradas com chave do Keystore — inúteis num restauro), o índice **Meus PDFs** (`databases/ilyp_history.db`, texto dos documentos) e **crash reports** (`files/crash/`). | Média | `res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml` excluíam só o cofre. | Exclusões adicionadas nos dois arquivos (cloud-backup e device-transfer). Teste: `IncomingUriGuardTest.backupRulesKeepPrivateDataOnDevice`. |
| 3 | Sem atualização automática de dependências. | Baixa | Não havia `.github/dependabot.yml`. | Dependabot semanal para Gradle (`/android`) e GitHub Actions. |

## Pendências (não corrigidas)

| # | Achado | Sev. | Evidência | Recomendação |
|---|--------|------|-----------|--------------|
| P1 | PdfBox carrega PDFs inteiros na RAM: 14 chamadas `PDDocument.load(...)` sem `MemoryUsageSetting` (só 1 usa). PDF grande/“bomba” pode estourar memória (o app usa `largeHeap`). | Média (disponibilidade) | `grep PDDocument.load android/app/src/main/java` | Usar `MemoryUsageSetting.setupMixed(…)` com arquivo temporário e checar nº de páginas/tamanho antes; precisa de teste em aparelho, por isso fica para um PR próprio. O limite de 200 MB na entrada (`IncomingFiles.MAX_BYTES`) já reduz o risco. |
| P2 | `file_paths.xml` expõe `cache-path path="/"` e `external-files-path path="."`: qualquer arquivo do cache (inclusive `vault-open/`) **pode** virar URI do FileProvider. O provider não é exportado e os grants são temporários, então só o próprio app consegue gerar a URI. | Baixa | `res/xml/file_paths.xml` | Restringir aos subdiretórios realmente compartilhados (`results/`, `shared/`, `converted_pdfs/`, `incoming/`, `edited_images/`…) após mapear todos os `getUriForFile`. |
| P3 | `permissions: contents: write` no workflow inteiro (necessário só para o passo de Release em tags). Em PR de fork o GitHub já reduz para leitura. | Baixa | `.github/workflows/android.yml:12` | Separar a Release num job próprio com `contents: write`; o build com `contents: read`. |
| P4 | Ações fixadas por tag maior (`@v4`, `@v2`), não por SHA. | Baixa | `android.yml` (`actions/checkout@v4`, `softprops/action-gh-release@v2`…) | Fixar por SHA (o Dependabot passa a atualizar). |
| P5 | Cleartext permitido para `38.49.216.109` (API sem TLS). | Baixa (restrita a 1 host) | `res/xml/network_security_config.xml` | Remover quando a API tiver HTTPS (TODO já no arquivo). |

## Verificado e OK

- **Componentes exportados**: só `MainActivity` (launcher, App Links com `autoVerify` só para `iloveyoupdf.org`/`www`, VIEW/SEND de documentos) e `QuickWidgetReceiver` (APPWIDGET_UPDATE, exigido pelo sistema). `DocumentActivity`, `FileProvider`, `OfficeEngineService` e `ReadAloudService` são `exported="false"`.
- **debuggable**: não declarado; release usa `isMinifyEnabled = true` e `isShrinkResources = true` (`app/build.gradle.kts`).
- **Rede**: `base-config cleartextTrafficPermitted="false"`, sem `user` CAs. Relay e scanner ao vivo só seguem links do QR para `iloveyoupdf.org`/`www` ou servidor configurado, http só para o host permitido (`relaysend/RelayLink.kt` `trusted`, `LiveScan.kt` `LiveLink.parse`); timeouts 10/60/30 s.
- **Cofre**: PIN de 4–12 dígitos com PBKDF2 (120 000 iterações, sal aleatório de 16 bytes, comparação em tempo constante) e bloqueio progressivo de 30 s até 1 h (`vault/VaultLock.kt`); arquivos cifrados com Tink + Keystore; excluído do backup.
- **Entrada de arquivos**: tipo (PDF/imagem), limite de 200 MB no tamanho declarado **e** durante a cópia, nome saneado sem separadores de caminho (`share/IncomingFiles.kt` `cacheName`) — sem path traversal no cache.
- **WebView**: Word→PDF usa JS com `blockNetworkLoads` e uma ponte JS que só expõe o callback de “renderizado” (`DocxWebRenderer.kt`); HTML→PDF de texto do usuário roda com JS desligado e offline (`HtmlToPdfConverter.kt`). URL→PDF carrega o endereço digitado pelo próprio usuário.
- **Crash reports**: locais, URIs e caminhos mascarados (`crash/CrashReporter.kt` `sanitize`); agora também fora do backup.
- **CI**: sem `pull_request_target`; o keystore é decodificado para `$RUNNER_TEMP` sem ecoar o conteúdo; senhas só via `env` de secrets.
