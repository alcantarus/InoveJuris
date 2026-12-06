# Convites de membros persistidos no banco · 06/12/2026

Substitui a fila local (`localStorage`) da aba **Organização → Convites** por uma tabela
real com link de aceite público, envio por e-mail (SMTP existente) e WhatsApp.

## Como funciona

1. **Criar convite** (admin, `members.manage`): grava em `member_invites` com token
   único, perfil, organização, ambiente e validade de 7 dias.
2. **Enviar o link** `/convite/<token>`:
   - **E-mail** via `smtp_config` (nodemailer, mesma configuração do teste SMTP);
   - **WhatsApp** via `wa.me` (usa o telefone informado no convite, se houver);
   - ou simplesmente **copiar o link**.
3. **Aceite** pelo convidado em `/convite/<token>`:
   - deslogado: vê a prévia (e-mail mascarado, organização, perfil, validade) e entra para aceitar;
   - logado com o e-mail do convite: aceita e o vínculo é criado/reativado em `user_organizations`
     com o perfil escolhido;
   - e-mail sem usuário cadastrado: o administrador precisa criar o acesso em Usuários.
4. **Gestão**: reenviar (renova token e validade), revogar, excluir, copiar link.
5. **Migração**: convites pendentes antigos do `localStorage` são importados automaticamente
   na primeira carga da aba e a chave local é removida.

## Segurança

- `member_invites` com RLS habilitada e **sem policies**: `anon`/`authenticated` não acessam
  a tabela; somente RPCs `SECURITY DEFINER` e o servidor (`service_role`).
- `anon` executa apenas `app_preview_member_invite(token)` (prévia pública, e-mail mascarado).
- Criar/reenviar/revogar/excluir exige administrador da organização (ou superadmin);
  listar também aceita `users.read`.
- Token de uso único, expira em 7 dias, revogável; o aceite exige sessão do e-mail convidado.
- Auditoria em `audit_logs` (`invite_created`, `invite_accepted`).

## Arquivos

| Camada | Arquivo |
|---|---|
| SQL | `supabase/migrations/20261206120000_member_invites.sql` |
| Verificação | `docs/VERIFY-CONVITES-REAIS-20261206.sql` |
| Rollback | `docs/ROLLBACK-CONVITES-REAIS-20261206.sql` |
| API de gestão | `app/api/organization/invites/route.ts` |
| API pública (prévia/aceite) | `app/api/invites/route.ts` |
| Página de aceite | `app/convite/[token]/page.tsx` |
| Aba de convites | `app/organizacao/ConvitesTab.tsx` |
| Login com retorno | `app/login/page.tsx`, `lib/auth.tsx` |
| Middleware | `middleware.ts` (rotas públicas `/convite/*` e `/api/invites`) |

## Teste manual

1. Organização → Convites → criar convite para um e-mail com usuário cadastrado.
2. Copiar link / enviar por e-mail / WhatsApp.
3. Abrir o link em outro navegador (sem sessão): deve mostrar a prévia e pedir login.
4. Entrar com o e-mail convidado: aceitar → vínculo criado na organização.
5. Repetir com e-mail sem usuário: aceite orienta cadastrar o usuário primeiro.
6. Revogar/expirar: o link deixa de ser aceitável.
