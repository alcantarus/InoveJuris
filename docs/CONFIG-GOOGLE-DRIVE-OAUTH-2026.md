# Configurar Google Drive (OAuth) — Centro de Backup — UI 2026

> Atualizado em 03/12/2026. O antigo menu **"OAuth consent screen"** não existe
> mais: o Google reorganizou tudo no **Google Auth Platform** (Overview,
> Branding, Audience, Clients, Data Access, Verification).

## Resumo

Para o backup do InoveJuris (uso pessoal, uma única conta Google), o caminho
mais simples é o **Personal mode**:

- Só a conta Google que criou o app pode autorizar;
- **Não exige verificação**;
- **Não expira o refresh token em 7 dias** (diferente do modo Testing);
- Não mostra a tela de "app não verificado";
- Cria o Client ID em um único passo.

> Personal mode é escolha única: depois não dá para mudar para External/Internal.
> Se um dia outra pessoa precisar usar, crie um projeto separado.

## Passo a passo (Personal mode — recomendado)

1. Abra **https://console.cloud.google.com/auth/overview/personal**
   (ou: Cloud Console → menu → **Google Auth Platform** → **Overview** →
   **Get started** → opção **Personal**).
2. Selecione/crie o projeto em modo pessoal.
3. **Application type**: escolha **Web application**.
4. Em **Authorized redirect URIs**, adicione exatamente (sem barra no fim):
   ```
   https://inove-juris.vercel.app/api/backup/google/callback
   http://localhost:3000/api/backup/google/callback
   ```
5. Deixe **"Use this client for an AI-powered agent"** desmarcado.
6. Aceite os Termos de Serviço → **Continue**.
7. Na janela **OAuth client created**, copie o **Client ID** e o **Client
   secret** (ou clique **Download JSON**). O secret **só aparece uma vez**.

### Ativar a Google Drive API

Se a API não foi habilitada automaticamente, abra:
**https://console.cloud.google.com/apis/library/drive.googleapis.com** →
**Enable**.

### Conferir escopos (Data Access)

Em **Google Auth Platform → Data Access**, confirme que existem:
- `https://www.googleapis.com/auth/drive.file`
- `email`
- `profile`

## Variáveis na Vercel

**Project → Settings → Environment Variables** (Production):

```env
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_BACKUP_REDIRECT_URI=https://inove-juris.vercel.app/api/backup/google/callback
```

Depois **faça um novo deploy** — mudança de env só vale após redeploy.

## No app

**Configurações → Gestão de Dados & Backup → Destinos → Conectar Google Drive**.

## Alternativa: External (vários usuários)

Se mais de uma conta Google precisar autorizar:

1. **Google Auth Platform → Overview → Get started** → **External**.
2. **Audience**: adicione os e-mails em **Test users** (até 100).
3. **Data Access**: adicione os escopos acima.
4. **Clients → Create client** → **Web application** → redirect URIs.
5. Copie Client ID/Secret.

Cuidados do modo External em **Testing**:
- Refresh token expira em ~7 dias (reconectar semanalmente);
- Para evitar, **Publish app** (gratuito). Escopos sensíveis podem exigir
  verificação; `drive.file` costuma ser não sensível, mas o Google pode pedir.

## Custo

- Criar projeto/credenciais: **grátis**;
- Google Drive API (uso de backup): **grátis** dentro da cota;
- Armazenamento: consome os **15 GB grátis** (Drive + Gmail + Photos);
- Não precisa de cartão nem de billing para este uso.

## Erros comuns

| Erro | Causa | Correção |
|---|---|---|
| `redirect_uri_mismatch` | URI diferente (http/https, barra, porta) | Cadastrar a URI exata |
| `access_blocked` / `access_denied` | Conta fora dos test users (External/Testing) | Adicionar e-mail em Audience → Test users |
| `client_user_mismatch` | Conta diferente da criadora (Personal mode) | Autorizar com a mesma conta que criou |
| `deleted_client` | Client inativo por 6 meses | Criar novo client |
| Token expira em 7 dias | App em Testing (External) | Publicar o app ou usar Personal mode |

## Observações

- O escopo `drive.file` só dá acesso aos arquivos que o próprio app criou —
  não ao restante do Drive.
- Se o secret vazar, use **Clients → cliente → Add Secret** (rotação) e
  desative o antigo.
- Clientes OAuth sem uso por 6 meses são excluídos automaticamente; use o
  backup periodicamente para mantê-lo ativo.
