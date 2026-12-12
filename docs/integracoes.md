# Integrações: e-mail, login com Google, Google Drive e Dropbox

Guia para o dono do site. Cada integração é **independente** e fica **desligada** enquanto as variáveis dela estiverem
vazias no `.env`: o site continua funcionando como hoje. Você pode ligar uma de cada vez.

> **Segurança das chaves — leia antes de começar**
> - As senhas, chaves e "secrets" que você vai copiar nos passos abaixo vão **só** para o arquivo
>   `/root/iloveyoupdf/.env` na VPS. Ele **não** está no Git (está no `.gitignore`).
> - **Nunca** cole essas chaves no chat (nem com o Claude, nem com ninguém), em issues, prints ou commits.
>   Ninguém do projeto precisa delas: você mesmo as coloca no `.env`.
> - Se uma chave vazar, gere outra no painel do provedor e apague a antiga.

Resumo do que vai no `.env` no final (tudo explicado abaixo):

```dotenv
# E-mail (Brevo)
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=<login SMTP do Brevo>
SMTP_PASS=<chave SMTP do Brevo>
SMTP_FROM=iloveyoupdf <nao-responda@iloveyoupdf.org>

# Login com Google
AUTH_GOOGLE_ID=<ID do cliente>.apps.googleusercontent.com
AUTH_GOOGLE_SECRET=<chave secreta do cliente>

# Google Drive (pode ser o MESMO cliente do login)
GDRIVE_CLIENT_ID=<ID do cliente>.apps.googleusercontent.com
GDRIVE_CLIENT_SECRET=<chave secreta do cliente>
GDRIVE_API_KEY=<chave de API>

# Dropbox
DROPBOX_CLIENT_ID=<App key>
DROPBOX_CLIENT_SECRET=<App secret>
```

---

## 0. Antes do domínio: o que já dá para ligar

Hoje o site responde em `http://38.49.216.109:3080` e o domínio `iloveyoupdf.org` ainda não aponta para a VPS.

| Integração | Funciona antes do domínio? |
|---|---|
| E-mail (SMTP) | **Sim.** Os links nos e-mails usam o `AUTH_URL` (hoje `http://38.49.216.109:3080`). Só a entrega melhora muito depois de autenticar o domínio (passo 1.4). |
| Login com Google | **Não.** O Google só aceita endereço de retorno (redirect URI) com **https e domínio** — ele recusa `http://` e recusa IP (`http://38.49.216.109:3080/...` dá erro "URI inválido"). A única exceção é `http://localhost`. |
| Google Drive | **Não**, pelo mesmo motivo do Google. |
| Dropbox | **Não.** O Dropbox também exige `https` (ou `http://localhost`). |

O que você **pode** fazer já: criar as contas, os projetos e os apps, deixando os redirect URIs com `https://iloveyoupdf.org/...`.
Quando o domínio estiver no ar com HTTPS (perfil `proxy` do Caddy, ver `infra/README.md`) e o `AUTH_URL` for
`https://iloveyoupdf.org`, basta colar as chaves no `.env` e reiniciar.

> **Quero testar o Google antes do domínio (opcional, avançado).** Dá para testar só no seu computador com um túnel SSH:
> cadastre também `http://localhost:3080/api/auth/callback/google` (e `.../api/cloud/gdrive/callback`) no cliente OAuth,
> rode `ssh -L 3080:localhost:3080 root@38.49.216.109` no seu computador, troque temporariamente `AUTH_URL=http://localhost:3080`
> no `.env`, reinicie e abra `http://localhost:3080`. **Enquanto isso estiver assim, os links de e-mail e logins dos
> outros visitantes quebram**: volte o `AUTH_URL` ao normal ao terminar.

---

## 1. E-mail com o Brevo (SMTP grátis)

O site usa SMTP genérico: Brevo, Resend, Mailgun, Gmail etc. Este guia usa o **Brevo** (plano grátis: 300 e-mails/dia).

O que o e-mail liga no site:
- **Confirmação de e-mail no cadastro** (link vale 24 h; a conta funciona antes, com um aviso para confirmar);
- **"Esqueci minha senha"** (link vale 1 h e só funciona uma vez);
- **Pedido de assinatura**: campo "E-mail de quem vai assinar" envia o link, e você recebe um e-mail quando assinarem,
  com o PDF assinado anexado (ou um link para o painel, se o PDF for maior que 8 MB).

### 1.1 Criar a conta
1. Abra <https://www.brevo.com> e clique em **Sign up free** (canto superior direito).
2. Cadastre com seu e-mail e senha e confirme o e-mail que o Brevo manda.
3. Preencha o questionário inicial (nome, empresa "iloveyoupdf", site `iloveyoupdf.org`). Quando perguntar o plano,
   escolha **Free**. *Print: tela com três cartões de planos; o "Free" fica à esquerda.*

### 1.2 Pegar host, porta, usuário e senha SMTP
1. No canto superior direito, clique no seu nome → **SMTP & API**.
   *Print: menu suspenso com "Senders, Domains & Dedicated IPs", "SMTP & API", "Users"…*
2. Abra a aba **SMTP**. Você verá uma caixa com:
   - **SMTP Server**: `smtp-relay.brevo.com` → vai em `SMTP_HOST`
   - **Port**: `587` → vai em `SMTP_PORT`
   - **Login**: algo como `8a1b2c001@smtp-brevo.com` → vai em `SMTP_USER`
3. Clique em **Generate a new SMTP key**, dê o nome `iloveyoupdf-vps` e clique **Generate**.
   Copie a chave que aparece (começa com `xsmtpsib-`) → vai em `SMTP_PASS`.
   *A chave só aparece uma vez. Se perder, gere outra e apague a antiga.*

### 1.3 Remetente (`SMTP_FROM`)
O Brevo só envia de um remetente verificado.
- **Antes do domínio**: em **Senders, Domains & Dedicated IPs → Senders → Add a sender**, cadastre um e-mail seu
  (por exemplo seu Gmail) e confirme o código que chega nele. Use `SMTP_FROM=iloveyoupdf <seu-email@gmail.com>`.
  Funciona, mas alguns e-mails podem cair no spam.
- **Com o domínio (recomendado)**: siga o passo 1.4 e use `SMTP_FROM=iloveyoupdf <nao-responda@iloveyoupdf.org>`.

### 1.4 Autenticar o domínio (quando `iloveyoupdf.org` estiver no seu DNS)
1. **Senders, Domains & Dedicated IPs → Domains → Add a domain** → digite `iloveyoupdf.org`.
2. O Brevo mostra 3–4 registros DNS (um código de verificação `brevo-code`, **DKIM** e **DMARC**; às vezes SPF).
   *Print: tabela com colunas Type / Host / Value e um botão "Copy" em cada linha.*
3. No painel do seu registrador de domínio, crie exatamente esses registros (tipo, nome e valor copiados).
4. Volte ao Brevo e clique **Authenticate this email domain**. Pode levar de minutos a algumas horas.

### 1.5 Linhas do `.env`
```dotenv
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=8a1b2c001@smtp-brevo.com
SMTP_PASS=xsmtpsib-...sua-chave...
SMTP_FROM=iloveyoupdf <nao-responda@iloveyoupdf.org>
```
Limites anti-abuso (opcionais, já têm padrão): `MAIL_MAX_PER_USER_HOUR=10`, `MAIL_MAX_PER_IP_HOUR=20`
(e no máximo 5 e-mails por hora para o mesmo destinatário).

**Teste:** crie uma conta nova no site com um e-mail seu → deve chegar "Confirme seu e-mail no iloveyoupdf".
Depois, em **Entrar**, clique **Esqueci minha senha**.

---

## 2. Login com Google e Google Drive (Google Cloud)

Um único **projeto** e um único **cliente OAuth** servem para as duas coisas (login e Drive).

### 2.1 Criar o projeto
1. Abra <https://console.cloud.google.com> com a conta Google que vai administrar o site.
2. No topo, clique no seletor de projetos → **Novo projeto** → nome `iloveyoupdf` → **Criar**.
   *Print: janela "Novo projeto" com os campos Nome do projeto e Local.*
3. Confirme que o projeto `iloveyoupdf` está selecionado no topo da página.

### 2.2 Ativar as APIs (só para o Drive)
Menu ☰ → **APIs e serviços → Biblioteca**. Procure e clique **Ativar** em:
- **Google Drive API**
- **Google Picker API** (é o seletor de arquivos do botão "Importar do Drive")

### 2.3 Tela de consentimento (Google Auth Platform)
1. Menu ☰ → **APIs e serviços → Tela de consentimento OAuth** (o Google pode chamar de **Google Auth Platform**).
   Clique **Começar**.
2. **Informações do app**: nome `iloveyoupdf`, e-mail de suporte (o seu). **Avançar**.
3. **Público**: escolha **Externo**. **Avançar**.
4. **Dados de contato**: seu e-mail. **Avançar**, aceite a política e **Criar**.
5. Em **Branding** (Identidade visual): logotipo (`brand/favicon-simbolo.jpg`), página inicial `https://iloveyoupdf.org`,
   política de privacidade `https://iloveyoupdf.org/pt-BR/privacy`, termos `https://iloveyoupdf.org/pt-BR/terms`,
   e em **Domínios autorizados** adicione `iloveyoupdf.org`. **Salvar**.
6. Em **Acesso a dados** (Data access) → **Adicionar ou remover escopos**, marque:
   - `openid`
   - `.../auth/userinfo.email` (email)
   - `.../auth/userinfo.profile` (profile)
   - `.../auth/drive.file` — "Ver, editar, criar e excluir apenas os arquivos específicos do Google Drive que você usa com este app".
     *Se não aparecer na lista, cole `https://www.googleapis.com/auth/drive.file` em "Adicionar escopos manualmente".*
   **Atualizar** e **Salvar**. Esses escopos não são "sensíveis": o Google não exige auditoria.
7. Em **Público**, clique **Publicar app** → **Confirmar** (status "Em produção"). Enquanto estiver "Em teste",
   só os e-mails da lista de testadores conseguem entrar.

### 2.4 Criar o cliente OAuth
1. **APIs e serviços → Credenciais → + Criar credenciais → ID do cliente OAuth**.
2. Tipo de aplicativo: **Aplicativo da Web**. Nome: `iloveyoupdf-web`.
3. **Origens JavaScript autorizadas** → adicione:
   - `https://iloveyoupdf.org`
4. **URIs de redirecionamento autorizados** → adicione **exatamente** (sem barra no final):
   - `https://iloveyoupdf.org/api/auth/callback/google` ← login com Google
   - `https://iloveyoupdf.org/api/cloud/gdrive/callback` ← Google Drive
   *Print: dois campos "URIs 1" e "URIs 2" com esses endereços.*
   > O Google **não aceita** `http://38.49.216.109:3080/...` (IP e sem https). Veja a seção 0.
5. **Criar**. Aparece uma janela com **ID do cliente** (termina em `.apps.googleusercontent.com`) e **Chave secreta do cliente**
   (começa com `GOCSPX-`). Copie os dois (ou baixe o JSON) — vão para o `.env`, nunca para o chat.

### 2.5 Chave de API (para "Importar do Drive")
1. **Credenciais → + Criar credenciais → Chave de API**. Copie a chave (começa com `AIza`).
2. Clique na chave criada para **restringi-la**:
   - **Restrições de aplicativo** → **Sites (referenciadores HTTP)** → adicione `https://iloveyoupdf.org/*`;
   - **Restrições de API** → **Restringir chave** → marque **Google Picker API**. **Salvar**.

Sem a `GDRIVE_API_KEY` o site mostra só "Salvar no Google Drive" (o "Importar do Google Drive" fica escondido).

### 2.6 Linhas do `.env`
```dotenv
AUTH_GOOGLE_ID=123456789012-abc...apps.googleusercontent.com
AUTH_GOOGLE_SECRET=GOCSPX-...
GDRIVE_CLIENT_ID=123456789012-abc...apps.googleusercontent.com
GDRIVE_CLIENT_SECRET=GOCSPX-...
GDRIVE_API_KEY=AIza...
```
(`GDRIVE_*` podem repetir os valores de `AUTH_GOOGLE_*`. Se preferir, crie um segundo cliente só para o Drive.)

Como o login funciona:
- O botão **Continuar com Google** só aparece quando `AUTH_GOOGLE_ID` e `AUTH_GOOGLE_SECRET` estão preenchidos.
- Se já existir uma conta com o mesmo e-mail, o Google entra **nessa conta** — desde que o Google diga que o e-mail é
  verificado. Se a conta antiga nunca confirmou o e-mail, a senha dela é removida por segurança (alguém poderia ter
  cadastrado o e-mail de outra pessoa); o dono pode criar uma senha nova em "Esqueci minha senha".

---

## 3. Dropbox

1. Abra <https://www.dropbox.com/developers/apps> e clique **Create app**.
2. **Choose an API**: **Scoped access**.
3. **Choose the type of access**: **Full Dropbox** (para importar de qualquer pasta). Os arquivos salvos pelo site vão para a pasta
   `/iloveyoupdf/`.
4. **Name your app**: `iloveyoupdf` (se já existir, `iloveyoupdf-org`). **Create app**.
5. Aba **Permissions**: marque
   - `files.metadata.read`
   - `files.content.read`
   - `files.content.write`

   e clique **Submit** no rodapé. *Print: lista de caixas de seleção agrupadas em "Files and folders".*
6. Aba **Settings**:
   - **Redirect URIs** → digite `https://iloveyoupdf.org/api/cloud/dropbox/callback` e clique **Add**.
     (O Dropbox também recusa `http://` com IP.)
   - Copie **App key** → `DROPBOX_CLIENT_ID` e clique **Show** em **App secret** → `DROPBOX_CLIENT_SECRET`.
7. Status **Development** permite até 500 usuários conectados. Para mais, clique **Apply for production** na mesma aba.

```dotenv
DROPBOX_CLIENT_ID=abcd1234efgh567
DROPBOX_CLIENT_SECRET=ijkl8901mnop234
```

---

## 4. Colocar as chaves na VPS e reiniciar

1. Entre na VPS e abra o `.env`:
   ```sh
   cd /root/iloveyoupdf
   nano .env
   ```
2. Preencha as linhas das integrações que você criou (veja os blocos acima). Deixe vazias as que não quiser ligar.
   Confira também:
   - `AUTH_SECRET` preenchido (já é obrigatório para contas). Ele também é a chave que criptografa os tokens do Drive/Dropbox:
     **se você trocar o `AUTH_SECRET`, todos precisarão reconectar o Drive/Dropbox** (e entrar de novo no site).
   - `AUTH_URL=https://iloveyoupdf.org` quando o domínio estiver no ar (hoje `http://38.49.216.109:3080`).
3. Salve (`Ctrl+O`, `Enter`, `Ctrl+X`) e reinicie só o site:
   ```sh
   docker compose up -d web
   ```
4. Confira se ligou (deve mostrar `"mail":true`, `"google":true` e os provedores em `cloud.enabled`):
   ```sh
   curl -s http://127.0.0.1:3080/api/account/me
   ```
   Se algo não aparecer, veja os logs: `docker compose logs --tail=50 web` (falhas de SMTP aparecem como `[mail] send failed`).

## 5. Onde cada coisa aparece no site

| O quê | Onde |
|---|---|
| Aviso "Confirme seu e-mail" + "Enviar de novo" | Meus arquivos e Pedidos de assinatura, para contas não confirmadas |
| "Esqueci minha senha" | Tela **Entrar** (sem SMTP, continua o texto "em breve") |
| "E-mail de quem vai assinar (opcional)" | **Pedidos de assinatura → Novo pedido** |
| Continuar com Google | Telas **Entrar** e **Criar conta** |
| Salvar no Drive/Dropbox | Resultado de cada ferramenta e cada arquivo em **Meus arquivos** |
| Importar do Drive/Dropbox | Área de envio das ferramentas e topo de **Meus arquivos** |
| Conectar / Desconectar | Barra lateral de **Meus arquivos** ("Armazenamento na nuvem") |
