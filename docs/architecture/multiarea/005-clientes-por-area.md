# 005 — Clientes por Área (leitura de seções + gestão de definições)

## Banco

- Migration: `supabase/migrations/20261214212000_clientes_por_area.sql`
  (sha256 `e6bf9e981ae5ca2087c12f2755fd102fc3aac8931bfd50e1285ea04cd941607e`).
- Aplicada em **2026-12-14T21:31:29Z** (UTC) como `postgres`, em transação controlada
  com pós-check read-only. Não reaplica 002/003/004.
- Ensaio anterior: **32/32 PASS** em transação única com `ROLLBACK`
  (`resultado-ensaio-clientes-area.json`).
- Nenhuma tabela criada/alterada. 7 funções novas (owner `postgres`,
  `SECURITY DEFINER`, `search_path` fixo):
  - `_app_client_area_field_scope` (interna, só owner);
  - `app_client_area_sections`, `app_client_area_definition_save`,
    `app_client_area_definition_activate`, `app_client_area_definition_retire`,
    `app_client_area_definition_dependencies`, `app_client_area_definition_delete`
    (EXECUTE só `service_role`; `anon`/`authenticated` sem EXECUTE).
- Permissão `clients.fields.manage` criada em `public.permissions` **sem concessão
  automática** a nenhum papel.

## Regra de autorização

- Admin da organização ativa e superadmin autorizado (id 1/2) gerenciam definições
  da área no escopo da sessão.
- Demais usuários: precisam de acesso à área **E** `clients.fields.manage`.
- Editar valores de cliente: acesso à área **E** `clients.update`
  (`app_replace_client_area_fields`, já existente).
- Exclusão definitiva: somente superadmin autorizado, e somente sem valores,
  grupos ou auditoria; caso contrário, retirada lógica.
- `cardinality='grouped'`, `value_type='secret'` e `sensitivity='credential'`
  são recusados nesta entrega (sem interface que finja salvá-los).

## API

`POST /api/clientes/areas` (`app/api/clientes/areas/route.ts`):
` sections`, `save_values`, `definitions`, `definition_save`, `definition_activate`,
`definition_retire`, `definition_dependencies`, `definition_delete`.
Organização/ambiente/usuário vêm da sessão validada; o corpo nunca é prova de
autorização. Projeções explícitas; nenhuma saída contém `inssPassword`,
credenciais ou dados de outra área.

## Interface

- Aba **“Áreas”** em `app/clientes/[id]/page.tsx` →
  `components/clients/ClientAreaSections.tsx`.
- Gestão de definições → `components/clients/ClientAreaDefinitions.tsx`.
- Cada área mostra apenas os campos autorizados; edição só com `can_update_values`;
  `grouped` não aparece.

## Testes

- SQL (ROLLBACK): 32 cenários (matriz de papéis, sessão, ambiente/organização,
  cliente compartilhado × restrito, área sem `clients.read`/`clients.update`,
  retirada preservando histórico, exclusão com/sem dependências, ACL).
- Vitest: `tests/api/clientes-areas.test.ts` (12 casos) + suíte completa.
- Gates: `npx tsc --noEmit`, `npm test`, ESLint dos arquivos alterados, `npm run build`.
