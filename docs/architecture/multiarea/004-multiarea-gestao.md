# 004 — Gestão multiarea (RPCs, APIs e telas)

## Banco

- Migration: `supabase/migrations/20261214203000_multiarea_gestao_rpcs.sql`
  (sha256 `f9b024bafda4a838ddcd8c42f8b6d3243beabe875e578974fc8b9897d5b682eb`).
- Aplicada em **2026-12-14T20:32:09Z** (UTC) como `postgres`, em uma transação
  controlada com pós-check. Não reaplica 002/003.
- Ensaio anterior: 47/47 PASS em transação única com `ROLLBACK`
  (`resultado-ensaio-gestao.json`), incluindo matriz de autorização, isolamento
  de organização/ambiente e atomicidade.

### Funções (owner `postgres`, `SECURITY DEFINER`, `search_path` fixo)

| Função | EXECUTE |
|---|---|
| `_app_multiarea_context(uuid,text)` (interna) | somente owner |
| `app_multiarea_catalog_create(uuid,text,text,text,text,integer)` | `service_role` |
| `app_multiarea_catalog_update(uuid,text,uuid,text,text,integer)` | `service_role` |
| `app_multiarea_catalog_deactivate(uuid,text,uuid,text)` | `service_role` |
| `app_multiarea_org_area_enable(uuid,text,uuid)` | `service_role` |
| `app_multiarea_org_area_disable(uuid,text,bigint)` | `service_role` |
| `app_multiarea_member_access_replace(uuid,text,bigint,text,bigint[])` | `service_role` |

`anon`/`authenticated` não executam nenhuma delas e continuam sem escrita
direta nas tabelas multiarea. Nenhuma tabela nova foi criada.

## Autorização

Valores de sessão vêm de `requireSessionContext()` (cookies `session_id` e
`app_env` → `app_validate_session`) e, dentro da RPC, de
`user_sessions.organization_id` da sessão validada. **Nunca** do corpo da
requisição.

| Ação | Superadmin autorizado (id 1/2) | Admin da organização | Usuário comum |
|---|---|---|---|
| Ler catálogo central | permitido (`settings.read` ou `users.read`) | permitido para escolher áreas | 403 (policy do banco ainda permite SELECT direto a `authenticated`) |
| Criar/editar/desativar catálogo | permitido | negado | negado |
| Habilitar/desabilitar área da organização | permitido no escopo da sessão | permitido na própria organização | negado |
| Ler concessões de membros | permitido no escopo | permitido na própria organização | negado |
| Alterar `all_enabled`/`selected` e grants | permitido no escopo | permitido na própria organização | negado |

Regras adicionais: superadmin autorizado = `is_superadmin` **e** id em (1,2);
admin da organização = vínculo ativo `role_key='admin'` na organização da
sessão; um admin não altera o acesso de um superadmin; nenhuma área desabilitada,
de catálogo inativo, de outra organização ou de outro ambiente é concedida.

## APIs (rotas de servidor, `runtime = 'nodejs'`)

| Rota | Ações | Leitura | Escrita |
|---|---|---|---|
| `POST /api/multiarea/catalogo` | `list`, `create`, `update`, `deactivate` | `settings.read` ou `users.read` | superadmin autorizado |
| `POST /api/multiarea/organizacao-areas` | `list`, `enable`, `disable` | `users.read` | `members.manage` (RPC exige admin da organização) |
| `POST /api/multiarea/acesso-usuario` | `get`, `save` | `users.read` | `members.manage` (RPC exige admin da organização) |

Todas validam a sessão no servidor, usam projeção explícita de colunas, nunca
devolvem `inssPassword`, credenciais de áreas ou dados de clientes, e mapeiam
erros para 400/401/403/404/409/500. As escritas usam exclusivamente as RPCs.

## Telas

- **Configurações → Áreas de Atuação**: `components/settings/AreasAtuacaoTab.tsx`
  (aba em `app/configuracoes/page.tsx`).
- **Organização → Áreas de Atuação**: `components/organizacao/AreasAtuacaoOrgTab.tsx`
  (aba em `app/organizacao/page.tsx`).
- **Organização → Usuários → Acesso por Área**: `components/organizacao/AcessoPorAreaCard.tsx`
  (etapa “Permissões” do assistente de usuário, ao editar um vínculo existente).

Controles de escrita são ocultados por papel apenas como UX; a API e o banco
são a barreira efetiva.

## Testes

- SQL (ensaio com ROLLBACK): 47 cenários (autorização, sessão, ambientes,
  duplicidade, catálogo inativo, área desabilitada, modos selected/all_enabled,
  falha no segundo grant, ACL de `anon`/`authenticated`/`service_role`).
- API/unitários (Vitest): `tests/multiarea-auth.test.ts`,
  `tests/api/multiarea-catalogo.test.ts`,
  `tests/api/multiarea-organizacao-areas.test.ts`,
  `tests/api/multiarea-acesso-usuario.test.ts`.
- `npx tsc --noEmit`, `npm test`, lint dos arquivos alterados e `npm run build`
  registrados no relatório da entrega.
