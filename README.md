# iloveyoupdf

Suíte de ferramentas PDF: site + app Android.

- `brand/` — logo, favicon e ícone do app
- `android/` — app Android (Kotlin/Compose, base ClearPDF MIT): ferramentas leves no aparelho, pesadas via API do site. Veja [android/README.md](android/README.md).

## App Android

- **Build:** só no GitHub Actions (`.github/workflows/android.yml`): lint, testes (com screenshots Roborazzi) e `assembleRelease` em todo PR/push que toque `android/**`. O APK universal assinado fica nos artefatos do run.
- **Release:** uma tag `vX.Y.Z-android` cria a GitHub Release com o APK (`v0.*` sai como pre-release).
- **Assinatura:** secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`; localmente o Gradle lê `keystore.properties`.
- **Escanear documento:** câmera com bordas automáticas (ML Kit) ou galeria, várias imagens; recorte em 4 cantos com correção de perspectiva ou em retângulo, girar, filtros (Original, Cores vivas, Tons de cinza, Preto e branco), numa página ou em todas; páginas A4/Carta/Ajustado e qualidade da imagem; um PDF com tudo ou um PDF por imagem. Cada página leva a marca iloveyoupdf.org no canto inferior direito. Arquivos: `iloveyoupdf.org-AAAA-MM-DD_HH-MM-SS.pdf` (lote: `-01`, `-02`…).
