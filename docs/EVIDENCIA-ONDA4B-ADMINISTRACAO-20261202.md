# Evidência — Onda 4B Administração (02/12/2026)

## Escopo

Onda 4B da Fase 3D/Frente 5: guards de UI (`useCan`/`BtnAcao`), `serverCan` nas rotas de API e Lote 2 RLS piloto em `test` para **Administração**: `/usuarios`, `/configuracoes`, `/auditoria` e `/organizacao`.

> **Status desta entrega:** código **publicado** (`bc7fc11`, correções em `dc1d62a`) e SQL **aplicado e verificado** em 02/12/2026 (`situacao=OK`, 10/10 policies restritivas, `backup_rows=10`). Teste negativo de API validado em Homologação (`admin_save_user` → **403**). Produção continua nas flags `canAccess*` até o Lote 3.

## Código (publicado)

| Arquivo | Entrega |
|---|---|
| `lib/permissions.ts` | `ADMIN_WRITE_FLAG` (ponte de produção até o Lote 3): `users.create/update/delete`, `members.manage` → `canAccessUsers`; `settings.update`, `backup.create` → `canAccessSettings`. `canFromFlags` consulta `PERMISSION_FLAG` e depois `ADMIN_WRITE_FLAG`. |
| `lib/server-auth.ts` | `serverCan` usa `canFromFlags`; em `test` consulta `user_can_for` com fallback para flags se a função ainda não existir. |
| `components/BtnAcao.tsx` | Nova prop `requireSuperadmin` (RBAC/restore) + `deniedTitle` padrão. |
| `app/usuarios/page.tsx` | “Novo Usuário” (`users.create`); submit (`users.update`/`users.create`). |
| `components/UserTable.tsx` | Editar (`users.update`) e Excluir (`users.delete`) via `useCan`. |
| `app/organizacao/page.tsx` | Ações de escrita (`members.manage`): novo escritório/usuário, editar escritório, adicionar/editar/revogar membro, usar como molde, salvar acesso, selecionar/cadastrar pessoa, salvar escritório e salvar tudo. |
| `app/configuracoes/page.tsx` | Guarda da página por `can('settings.read')` (fallback de carregamento na homologação). |
| `components/settings/GeneralTab.tsx` | Salvar (`settings.update`). |
| `components/settings/AppearanceTab.tsx` | Salvar (`settings.update`). |
| `components/settings/GoalsTab.tsx` | Salvar (`settings.update`). |
| `components/settings/SecurityAccessTab.tsx` | Salvar (`settings.update`). |
| `components/settings/IntegrationsApiTab.tsx` | Salvar/Testar SMTP (`settings.update`). |
| `components/settings/DataBackupTab.tsx` | Salvar agendamento, adicionar/remover regra e alternar dias (`settings.update`). |
| `components/settings/ProfilesTab.tsx` | Novo Perfil, toggle de permissão, Editar, Excluir e Salvar Perfil (`requireSuperadmin`). |
| `components/settings/DataImportTab.tsx` | “Iniciar Restauração” (`requireSuperadmin`). |
| `components/settings/SystemTab.tsx` | Configurar banco (`settings.update`); limpeza de auditoria (`audit.read`); salvar/restaurar conexão Supabase (`requireSuperadmin`). |
| `components/settings/LogoUpload.tsx` | Upload/remoção da logomarca (`settings.update`). |
| `app/api/organization/unified/route.ts` | Leitura (`companies`, `people_companies`, `profiles`, `access`, `preview`) exige `users.read`; escrita (`save_company`, `save_profile`, `link_member`, `set_member_profile`, `set_access`, `replace_access`) exige `members.manage`. |
| `app/api/organization/members/route.ts` | `list` exige `users.read`; `invite`/`update_role`/`remove` exigem `members.manage`. |
| `app/api/organization/demo-permissions/route.ts` | `targets`/`set` exigem `members.manage`; `my` segue livre para o próprio usuário. |
| `app/api/settings/update/route.ts` | Escrita de configuração exige `settings.update`. |
| `app/api/settings/smtp/test/route.ts` | Teste SMTP exige `settings.update`. |
| `app/api/backup/generate/route.ts` | Geração de backup exige `backup.create`. |
| `app/api/auth/session/route.ts` | `admin_save_user` exige `users.create` (novo) ou `users.update` (edição); `admin_delete_user` exige `users.delete`. Fecha o bypass da UI via flag `canAccessUsers`. |

**Validação local:** `npx tsc --noEmit` exit 0; `npm run build` exit 0 (20/20 páginas).

## Achado na validação manual (02/12) — corrigido

- **Heitor (demo) com módulo Usuários habilitado:** matriz mostra apenas leitura; em `/usuarios`, “Novo Usuário”/“Editar”/“Excluir” aparecem **desabilitados** (UI OK).
- **Gap de servidor:** `admin_save_user`/`admin_delete_user` passam por `/api/auth/session` e a RPC `_auth_require_admin` validava somente a flag `canAccessUsers`. Assim, quem tem o módulo Usuários poderia gravar por chamada direta, ignorando as chaves `users.create/update/delete` e a UI desabilitada.
- **Correção:** a rota agora chama `serverCan` antes da RPC (`users.create` para novo, `users.update` para edição, `users.delete` para exclusão). Em produção a ponte `ADMIN_WRITE_FLAG` (`users.* → canAccessUsers`) preserva o comportamento atual; em `test` vale o CRUD da empresa ativa.
- **Validação:** `npx tsc --noEmit` exit 0; `npm run build` exit 0 (20/20 páginas).
- **Validado em 02/12 (Homologação):** com `users.create/update/delete` removidas do Heitor, `/api/organization/permissions` retornou `env=test`, `users=["users.read"]` e a chamada direta a `admin_save_user` respondeu **403** `Acesso negado.` Nenhum usuário foi criado.

## SQL aplicado e verificado (02/12/2026)

- `docs/FORWARD-FASE3D-LOTE2-RLS-4B-ADMIN-TEST-20261202.sql`
- `docs/VERIFY-FASE3D-LOTE2-RLS-4B-ADMIN-TEST-20261202.sql`
- `docs/ROLLBACK-FASE3D-LOTE2-RLS-4B-ADMIN-TEST-20261202.sql`

### Cobertura (10 policies `AS RESTRICTIVE`, escopo `environment='test'`)

| Tabela | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `users` | `users.read` | `users.create` | `users.update` | `users.delete` |
| `system_settings` | `settings.read` | `settings.update` | `settings.update` | `settings.update` |
| `audit_logs` | `audit.read` | intocado | intocado | `audit.read` |

- **`organizations` ficou fora do 4B:** é catálogo global e **não possui coluna `environment`** (erro 42703 confirmado em 26/11 e em 02/12). Cercá-la por ambiente afetaria produção; entra no Lote 3 junto com o switch.
- Backup em `public.backup_fase3d_lote2_rls_4b_test_20261202`.
- Guard aborta reaplicação se as policies já existirem.
- Produção intocada: predicado `coalesce(environment,'production') <> 'test'` libera linhas de produção sem exigir CRUD.

### Resultado do VERIFY (obtido)

`situacao=OK`, `policies_encontradas=10`, `restritivas=10`, `escopadas_test=10`, `backup_rows=10`.

> Primeira tentativa (02/12) falhou com `42703 column "environment" does not exist` por incluir `organizations`; a transação foi revertida por inteiro (`backup_existe=null`, 0 policies do 4B). O lote foi corrigido para 10 policies e reexecutado com sucesso.

## Checklist de validação manual (após executar o FORWARD)

1. **Positivo — superadmin:** abrir `/usuarios`, criar/editar/excluir usuário; abrir `/configuracoes`, salvar Geral/Aparência/Metras, testar SMTP; abrir `/organizacao`, criar escritório/membro; abrir `/auditoria` e limpar um período de teste.
2. **Negativo — perfil sem `users.read`:** `/usuarios` deve negar acesso; chamadas diretas a `/api/organization/members` (`list`) devem responder 403.
3. **Negativo — perfil com `users.read` e sem `members.manage`:** consegue listar membros, mas `invite`/`update_role`/`remove` devem responder 403.
4. **Negativo — perfil com `settings.read` e sem `settings.update`:** a tela abre, mas salvar configuração, testar SMTP e gerar backup devem responder 403; botões guardados devem ficar desabilitados.
5. **Restore:** somente superadmin deve conseguir iniciar “Restauração”; os demais veem o botão desabilitado.
6. **Produção:** confirmar que uma operação em `environment='production'` continua funcionando pelas flags (o SQL 4B não deve restringir produção).
7. **API de usuários:** com perfil que tem o módulo mas não `users.create/update/delete`, chamada direta a `POST /api/auth/session` (`admin_save_user`/`admin_delete_user`) deve responder **403**. ✅ **Validado em Homologação:** `admin_save_user` → **403**.

## Publicação (02/12/2026)

- **Commit:** `bc7fc11` — `feat(fase3d): onda 4b administracao com guards e rls test` (30 arquivos).
- **Push:** `origin/main` (`92f94e8..bc7fc11`).
- **Deploy Vercel:** automático pelo push em `main`; status GitHub `Vercel | success | Deployment has completed` (deployment `F57eMwKnAVjvhhdnQEJQczb3Udnu`).
- **Produção:** `https://inove-juris.vercel.app` respondendo (tela de login).
- **Não versionados:** `mockup-inovejuris-permissoes.html` (untracked) e `tsconfig.tsbuildinfo` (artefato de build).

### Correções pós-validação (02/12/2026)

- **Commit:** `dc1d62a` — `fix(fase3d): corrige aliases no proxy e remocao de overrides na organizacao`.
- **Push:** `origin/main` (`c5cc97e..dc1d62a`).
- **Deploy Vercel:** automático pelo push em `main`; status `Vercel | success | Deployment has completed` (deployment `8CJSpD7eaw8ZNRk55WNYC7HPdv7s`).
- **Correção 1:** `permission_aliases` entrou nas tabelas globais do Proxy (`lib/supabase.ts`). O Proxy não injeta mais `environment=eq.production` numa tabela sem essa coluna — fecha o `400` que quebrava o carregamento do `/organizacao`.
- **Correção 2:** `saveAll` (`app/organizacao/page.tsx`) calcula `removedAllow` (overrides `allow` iniciais que saíram da seleção) e reenvia em `deny` ao `set_access`. Como o RPC apaga os overrides das chaves enviadas, desmarcar agora persiste. Chaves concedidas pelo perfil não são negadas (acesso herdado preservado).
- **Validação local:** `npx tsc --noEmit` sem erros e `npm run build` concluído (20/20 páginas).
- **Validação manual em Homologação (02/12):** após desmarcar `users.create/update/delete` do Heitor e salvar, `/api/organization/permissions` retornou `env="test"`, `is_demo=true`, `users=["users.read"]`. A chamada direta `admin_save_user` retornou **403** (`Forbidden`) com `{ success: false, error: "Acesso negado." }`, sem criar usuário. O guard bloqueia antes da RPC.
- **Observação de UI:** as chaves removidas passam a aparecer **vermelhas** (override `allow=false`), não cinzas. É negação explícita persistida pelo `set_access`; o acesso está corretamente bloqueado. Para devolver acesso, clicar na célula vermelha (volta a azul/`allow=true`).

## Riscos / pendências

- **SQL aplicado:** o piloto RLS 4B em `test` foi executado e verificado (`situacao=OK`, 10 policies, `backup_rows=10`).
- **`organizations` sem cobertura RLS neste lote:** a tabela é global; a escrita em `/organizacao` segue protegida apenas pela rota (`serverCan('members.manage')`) até o Lote 3.
- **Execução de 02/12 falhou e nada foi aplicado:** o FORWARD original incluía `organizations` e abortou com `42703 column "environment" does not exist`; como rodava em `begin/commit`, a transação foi revertida por inteiro.
- **Leitura de identidade (`users` SELECT):** em `test`, usuários sem `users.read` deixam de ler a tabela `users` diretamente. Joins de nome em módulos como `/processos`, `/contratos`, `/advogados` e `/prazos` podem exibir relação vazia para perfis sem `users.read`. Validar no checklist; se houver regressão aceitável, ajustar a policy de SELECT ou migrar esses nomes para RPC de servidor.
- **Produção:** nenhuma mudança de runtime; flags `canAccess*` até o Lote 3.
- **Commit/deploy:** publicados (`bc7fc11`, `c5cc97e` e correções em `dc1d62a`); deploy Vercel success.
