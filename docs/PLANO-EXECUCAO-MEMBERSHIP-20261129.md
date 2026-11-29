# Plano de execução — Item 4: Membership usuário ↔ organização

**Data:** 29/11/2026 · **Status:** APROVADO pelo usuário para execução
**Premissa:** banco único; `production` e `test` são valores de `environment`.
**Regra operacional:** nenhum SQL é executado pelo agente. O usuário roda os
arquivos `docs/FORWARD-*`, `docs/VERIFY-*` e `docs/ROLLBACK-*` no SQL Editor e
cola os resultados. Nenhum commit/publicação sem pedido explícito.

---

## 1. Decisões aprovadas (origem: protótipos em `docs/`)

| Decisão | Valor |
|---|---|
| Identidade | Uma conta (`users`) por pessoa; e-mail global |
| Vínculo | Várias organizações por usuário, com **cargo por vínculo** |
| Produção | Pedro é `admin` no Escritório Avante e `lawyer` no Escritório Dr. Anderson Alcântara |
| Homologação | Um tenant compartilhado (`is_demo = true`), com **permissões definidas uma a uma**, sem perfis `básico`/`avançado` pré-definidos |
| Cargos | `admin`, `lawyer`, `assistant`, `viewer` (conjunto mínimo, evoluível para RBAC) |
| Admin da homologação | Equipe do sistema; o admin da empresa só convida gente da própria equipe |
| Troca de empresa | Seletor no login + troca durante a sessão, com JWT re-assinado |
| Break-glass | Superadmin, motivo obrigatório, expiração automática (15–30 min) |
| LGPD | Consentimento versionado, portabilidade, exclusão/anonimização, relatório de acesso, auditoria |
| Isolamento | RLS por vínculo; nenhuma opção de permissão abre dados de outro prospecto |

Protótipos aprovados: `docs/MOCKUP-RECURSOS-MULTITENANT-20261129.html`,
`docs/PROTOTIPO-MULTIPLAS-EMPRESAS-20261129.html`,
`docs/PROTOTIPO-VITRINE-MULTITENANT-20261129.html`.

---

## 2. Estado atual levantado (factual)

- `organizations` existe, é catálogo **sem `environment`**; 2 linhas:
  `eaf29983-…` (Alcântara, `is_demo=false`) e `cf4c416b-…` (demonstração, `is_demo=true`).
- **`user_organizations` já existe**: `id, user_id, organization_id, role_id, created_at`,
  2 linhas (ambas `user_id=2`, `role_id` 1 e 104), sem `environment`. É a tabela
  canônica de membership — **não criar `organization_members` duplicada**.
- `users` tem `organization_id` (org padrão) e `environment`.
- `user_sessions` **não tem** `organization_id`; a org ativa hoje vem de
  `lib/organization.ts`: `test` → org demo; `production` → `users.organization_id`.
- JWT (`lib/jwt.ts`) já carrega `organization_id` (10 min) e passa por preflight
  no PostgREST antes de chegar ao navegador.
- Helpers em `public`: `_rls_claims()`, `_rls_user_id()` (retorna `bigint`),
  `_rls_environment()`, `_rls_is_superadmin()`, `_rls_session_valid()`,
  `_rls_can_access()`, `_rls_organization_id()`, `_rls_test_shared()`.
- Predicado canônico das policies (não alterar nesta fase):
  `_rls_can_access(environment) and ((environment='production' and
  organization_id=_rls_organization_id()) or (environment='test' and
  _rls_test_shared()))`.
- RPCs de sessão em `supabase/migrations/20261118150000_auth_session_hardening.sql`:
  `app_authenticate`, `app_complete_login`, `app_validate_session`,
  `app_heartbeat`, `app_logout`, `app_switch_environment`.
- Não existe seletor de organização na UI; `switch_environment` já re-assina o JWT.

---

## 3. Desenho da implementação

### 3.1 Membership (tabela existente)

Adicionar em `user_organizations` (aditivo, sem UPDATE em dados existentes):

| Coluna | Tipo | Uso |
|---|---|---|
| `role_key` | `text null` | `admin`/`lawyer`/`assistant`/`viewer`; `null` = legado, tratado como `viewer` até decisão de backfill |
| `is_active` | `boolean not null default true` | revogação imediata |
| `invited_by` | `bigint null` | quem concedeu o vínculo (auditoria e escopo de gestão) |
| `is_default` | `boolean not null default false` | org padrão do usuário |

**Não backfill automático:** as 2 linhas legadas ficam com `role_key = null`.
Antes de qualquer UPDATE, rodar `VERIFY-ROLES-LEGADOS-20261129.sql` (medição)
e decidir o mapeamento `role_id → role_key` com o usuário.

### 3.2 Helpers em schema privado

Criar `private` (fora dos schemas expostos da API) com:

- `private.user_org_ids()` → `setof uuid`: organizações ativas do `sub` da sessão.
- `private.user_admin_org_ids()` → `setof uuid`: mesmas, filtradas por `role_key='admin'`.

Ambos `security definer`, `set search_path = ''`, nomes totalmente qualificados,
`execute` revogado de `public` e concedido a `authenticated`. Isso evita
recursão de policies e segue a recomendação atual do Supabase.

### 3.3 Sessão e org ativa

- `user_sessions.organization_id uuid null` (aditivo).
- RPC `app_my_organizations(p_session_id)` → lista `id, name, is_demo, role_key,
  is_default` das organizações ativas daquele usuário.
- RPC `app_switch_organization(p_session_id, p_organization_id)` → valida
  vínculo ativo, atualiza `user_sessions.organization_id` e retorna sucesso.
- `lib/organization.ts` passa a preferir a org da sessão, validada por membership;
  mantém fallback legado enquanto a migração de código não termina.
- `/api/auth/session`: novas ações `my_organizations` e `switch_organization`,
  com re-assinatura do JWT (`withSessionToken`) e atualização de cookie.
- `AuthProvider`/`Sidebar`: seletor no login (após `authenticate`) e troca rápida
  no topo; `SessionMonitor` continua igual.

### 3.4 Permissões da homologação (Fase 2)

Nova tabela `demo_permissions`:

```
user_id bigint, organization_id uuid, permission_key text,
granted_by bigint, granted_at timestamptz,
PK (user_id, organization_id, permission_key)
```

Catálogo de 12 chaves (`p1..p12`) conforme protótipo vitrine. Regras:

- Um admin de produção só pode alterar permissões de usuários que compartilham
  uma organização `producao` com ele (helper `user_admin_org_ids()`).
- `permission_key` nunca inclui `admin`, nem acesso a outros prospectos.
- Toda alteração grava `audit_logs` com `organization_id` (demo) e o diff.

### 3.5 Segurança / LGPD (Fase 2)

- `break_glass_audits`: `admin_user_id, organization_id, reason, started_at,
  expires_at, ended_at`; expiração no app + registro no banco.
- `lgpd_consents`: `user_id, purpose, version, granted_at, revoked_at,
  environment`; finalidade e versão como no protótipo.
- RPCs `app_export_my_data`, `app_my_access_report`, `app_delete_my_data`
  (anonimização quando houver retenção legal).
- Painel "Postura de segurança" do protótipo vira tela real lendo dessas tabelas.

---

## 4. Fases, arquivos e gates

| Fase | Arquivos | Quem executa | Gate |
|---|---|---|---|
| 0 — Medição | `VERIFY-ROLES-LEGADOS-20261129.sql` | usuário | Nenhuma alteração |
| 0b — Papel do JWT | conferir `SUPABASE_JWT_ROLE` em Production | usuário | Deve ser `authenticated`; Development já confirmado. Se estiver `anon`, trocar `to authenticated` por `to anon` nas policies do FORWARD antes de executar |
| 1 — Fundação membership | `FORWARD/VERIFY/ROLLBACK-MEMBERSHIP-FUNDACAO-20261129.sql` | usuário | `VERIFY` = OK |
| 2 — Demo/LGPD | `FORWARD/VERIFY/ROLLBACK-DEMO-PERMISSIONS-LGPD-20261129.sql` | usuário | `VERIFY` = OK |
| 3 — Código servidor | rotas, `lib/organization.ts`, RPC actions | agente | `tsc` + `eslint` |
| 4 — UI | login, seletor, membros, permissões, break-glass | agente | `tsc` + `eslint` |
| 5 — Testes pgTAP | `supabase/tests/*_rls_test.sql` | usuário (`supabase test db`) | suite verde |
| 6 — Rollout | commit + push só com pedido explícito | agente/usuário | autorização |

Cada rotina declara/filtra `environment` quando a tabela o possui. Tabelas de
catálogo (`organizations`, `user_organizations`, `demo_permissions`,
`break_glass_audits`) são explícitamente declaradas como **globais**, sem
`environment`, e o VERIFY cobre essa distinção.

---

## 5. Reversibilidade

- Fase 1: `ROLLBACK-MEMBERSHIP-FUNDACAO-20261129.sql` remove colunas, helpers,
  RPCs, policies e o schema `private` criado — **preserva** a tabela de backup
  `backup_user_organizations_20261129`.
- Fase 2: rollback próprio, sem apagar audit_logs já gerados.
- Código: cada fase de UI é um commit separado; rollback é `git revert`.
- Nenhuma exclusão de dado de negócio sem medição prévia e autorização explícita.

---

## 6. Critérios de aceite

1. Pedro entra com a mesma conta e vê **duas empresas de produção** com cargos
   diferentes; trocar altera KPIs, membros e auditoria.
2. A homologação aparece com `role_key` nulo/demo e as permissões configuráveis
   por pessoa, com diff e auditoria.
3. A prévia "ver como a pessoa vê" oculta módulos sem permissão.
4. Break-glass expira sozinho e gera log.
5. Teste pgTAP: membro vê só sua org; não-membro não vê; admin só altera membros
   da própria org; `anon` recebe `42501`.
6. Nenhuma policy nova usa `using (true)` sem `to authenticated`.
