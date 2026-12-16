# Revisão de segurança do app Android (v0.9.0)

Revisão defensiva do app `com.iloveyoupdf.app` (código em `android/`). Não há segredos neste documento.
Severidades: **Alta**, **Média**, **Baixa**.

## Achados corrigidos neste PR

| # | Achado | Sev. | Evidência | Correção |
|---|--------|------|-----------|----------|
| 1 | Outro app podia mandar ao app (VIEW/SEND/SEND_MULTIPLE) uma URI que aponta para os **arquivos privados do próprio app**: `file:///data/data/com.iloveyoupdf.app/…` (cópias decifradas do cofre em `cache/`, assinaturas, bancos) ou `content://com.iloveyoupdf.app.provider/…` (o app tem acesso ao próprio provider). O app abria/copiava o arquivo e o usuário podia compartilhá-lo ou enviá-lo ao servidor. | Média | `AndroidManifest.xml` (filtros VIEW com `scheme="file"`/`content`, SEND/SEND_MULTIPLE); `MainActivity.kt` (`incomingPdfUri`, `isExternalDocument`, `ShareRouting.urisOf`) sem checar a origem. | `share/IncomingUriGuard.kt`: só `content`/`file`; recusa autoridades do próprio pacote e caminhos (canonizados, contra `../` e `/proc/self/root`) dentro de `dataDir`, `filesDir`, `cacheDir` etc. Aplicado em `MainActivity` e `ShareRouting.safeUrisOf`. Testes: `IncomingUriGuardTest`. |
| 2 | Backup/transferência incluía **assinaturas salvas** (`files/signature_vault/`, cifradas com chave do Keystore — inúteis num restauro), o índice **Meus PDFs** (`databases/ilyp_history.db`, texto dos documentos) e **crash reports** (`files/crash/`). | Média | `res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml` excluíam só o cofre. | Exclusões adicionadas nos dois arquivos (cloud-backup e device-transfer). Teste: `IncomingUriGuardTest.backupRulesKeepPrivateDataOnDevice`. |
| 3 | Sem atualização automática de dependências. | Baixa | Não havia `.github/dependabot.yml`. | Dependabot semanal para Gradle (`/android`) e GitHub Actions. |
| 4 | PdfBox carregava PDFs inteiros na RAM: 34 chamadas `PDDocument.load(...)` (13 no app, 21 em `pdf-core`) sem `MemoryUsageSetting`. PDF grande ou “bomba de descompressão” podia estourar a memória. | Média (disponibilidade) | `grep PDDocument.load android/` antes deste PR | Helper único `pdf-core/…/io/PdfLoad.kt`: `MemoryUsageSetting.setupMixed(32 MB)` com temporários em `cacheDir/pdfbox-tmp` (definido em `IlypApplication`); todas as chamadas passam por ele (a única restante já usava `setupTempFileOnly`). Teste: `PdfLoadTest` (PDF sintético de 1500 páginas, ~48 MB, acima do limite; também com senha). |
| 5 | `file_paths.xml` expunha `cache-path path="/"` e `external-files-path path="."`: qualquer arquivo do cache (inclusive `vault_open/`, cópias decifradas do cofre) podia virar URI do FileProvider. | Baixa | `res/xml/file_paths.xml` | Lista explícita só das pastas compartilhadas (`results/`, `shared/`, `incoming/`, `converted_pdfs/`, `pdf_images/`…, `Download/`, `Documents/`); `vault_open`, `pdfbox-tmp`, `office-*`, `ocr_cache` e a raiz do cache ficam de fora. Teste: `FilePathsTest`. |
| 6 | `permissions: contents: write` no workflow inteiro. | Baixa | `.github/workflows/android.yml` | `contents: read` no topo; a Release virou um job `release` próprio (só em tags `v*-android`) com `contents: write`, que baixa o artefato do build. |
| 7 | Ações fixadas por tag maior (`@v4`). | Baixa | `android.yml` | Todas fixadas por SHA com comentário da versão (`checkout v4.4.0`, `setup-java v4.9.1`, `setup-gradle v4.4.3`, `cache v4.3.0`, `upload-artifact v4.6.2`, `download-artifact v4.3.0`, `action-gh-release v2.6.2`); o Dependabot as atualiza. |

## Pendências (não corrigidas)

| # | Achado | Sev. | Evidência | Recomendação |
|---|--------|------|-----------|--------------|
| P1 | Cleartext permitido para `38.49.216.109` (API sem TLS). | Baixa (restrita a 1 host) | `res/xml/network_security_config.xml` | Remover quando a API tiver HTTPS (TODO já no arquivo). |
| P2 | Quando não há armazenamento externo, 15 telas salvam o resultado direto em `filesDir` (raiz), que o FileProvider não serve (nem antes deste PR): `getUriForFile` lança exceção nesse caso, sem expor nada. | Baixa (funcional) | `getExternalFilesDir(DIRECTORY_DOWNLOADS) ?: context.filesDir` | Usar `filesDir/outputs/` e listá-lo em `file_paths.xml`. |

## Verificado e OK

- **Componentes exportados**: só `MainActivity` (launcher, App Links com `autoVerify` só para `iloveyoupdf.org`/`www`, VIEW/SEND de documentos) e `QuickWidgetReceiver` (APPWIDGET_UPDATE, exigido pelo sistema). `DocumentActivity`, `FileProvider`, `OfficeEngineService` e `ReadAloudService` são `exported="false"`.
- **debuggable**: não declarado; release usa `isMinifyEnabled = true` e `isShrinkResources = true` (`app/build.gradle.kts`).
- **Rede**: `base-config cleartextTrafficPermitted="false"`, sem `user` CAs. Relay e scanner ao vivo só seguem links do QR para `iloveyoupdf.org`/`www` ou servidor configurado, http só para o host permitido (`relaysend/RelayLink.kt` `trusted`, `LiveScan.kt` `LiveLink.parse`); timeouts 10/60/30 s.
- **Cofre**: PIN de 4–12 dígitos com PBKDF2 (120 000 iterações, sal aleatório de 16 bytes, comparação em tempo constante) e bloqueio progressivo de 30 s até 1 h (`vault/VaultLock.kt`); arquivos cifrados com Tink + Keystore; excluído do backup.
- **Entrada de arquivos**: tipo (PDF/imagem), limite de 200 MB no tamanho declarado **e** durante a cópia, nome saneado sem separadores de caminho (`share/IncomingFiles.kt` `cacheName`) — sem path traversal no cache.
- **WebView**: Word→PDF usa JS com `blockNetworkLoads` e uma ponte JS que só expõe o callback de “renderizado” (`DocxWebRenderer.kt`); HTML→PDF de texto do usuário roda com JS desligado e offline (`HtmlToPdfConverter.kt`). URL→PDF carrega o endereço digitado pelo próprio usuário.
- **Crash reports**: locais, URIs e caminhos mascarados (`crash/CrashReporter.kt` `sanitize`); agora também fora do backup.
- **CI**: sem `pull_request_target`; o keystore é decodificado para `$RUNNER_TEMP` sem ecoar o conteúdo; senhas só via `env` de secrets.
