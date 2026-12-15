# App Android: compartilhar, "Abrir com", atalhos e widget

## Abrir com (ACTION_VIEW)
PDFs (`content://` e `file://`) abertos a partir do WhatsApp, do e-mail ou do app Arquivos abrem direto no leitor do app, numa janela própria (`DocumentActivity`). Word, Excel, PowerPoint, texto e imagem também são aceitos.

## Compartilhar (ACTION_SEND / ACTION_SEND_MULTIPLE)
PDFs e imagens (`image/*`), um ou vários arquivos:
1. Cada arquivo é **copiado para `cache/incoming/`** com a permissão temporária da URI recebida. O app nunca guarda a URI de origem nem chama `takePersistableUriPermission`. As ferramentas leem a cópia pelo FileProvider do app.
2. Arquivos recusados geram um aviso: tipo que não é PDF nem imagem, arquivo acima de 200 MB, falta de permissão de leitura ou erro de leitura. Os demais seguem.
3. A tela **"Compartilhado com o app"** lista só as ferramentas que aceitam aqueles arquivos: PDF → juntar, dividir, OCR, proteger…; imagens → scanner, imagem para PDF… A ferramenta escolhida já abre com todos os arquivos.

Código: `share/IncomingFiles.kt`, `share/ShareRouting.kt`, `MainActivity`.

## Atalhos do ícone
- 5 estáticos (`res/xml/shortcuts.xml`).
- Até 3 **dinâmicos** com as últimas ferramentas usadas (`shortcuts/RecentTools.kt`), atualizados sempre que uma ferramenta é aberta e limitados pelo máximo do launcher. Cada um abre `iloveyoupdf://tool/<id>`.

## Widget da tela inicial (Jetpack Glance)
`widget/QuickWidget.kt`: widget redimensionável com o botão **"Escanear agora"**, que abre o scanner, e os **3 últimos arquivos gerados** pelo app. Tocar num arquivo abre o arquivo; "Ver todos" abre o histórico. Sem arquivos, o widget mostra um estado vazio. No tamanho mínimo aparece só o botão. Usa a paleta da marca, nos modos claro e escuro, em pt-BR, es e en, com descrições de acessibilidade. O widget é atualizado quando um arquivo gerado entra no histórico.
