# Handoff — Item 4 (Membership), 29/11/2026

## Estado

- Plano de execução **aprovado pelo usuário**: `PLANO-EXECUCAO-MEMBERSHIP-20261129.md`.
- Protótipos aprovados e preservados:
  - `MOCKUP-RECURSOS-MULTITENANT-20261129.html`
  - `PROTOTIPO-MULTIPLAS-EMPRESAS-20261129.html`
  - `PROTOTIPO-VITRINE-MULTITENANT-20261129.html`
- **Nenhum SQL foi executado.** Nenhuma alteração de código de aplicação foi
  feita para o item 4 ainda. Nada foi publicado.

## Arquivos prontos para execução (pelo usuário, no SQL Editor)

1. `VERIFY-ROLES-LEGADOS-20261129.sql` — Fase 0, somente leitura. Mede os 2
   vínculos legados em `user_organizations` (`role_id` 1 e 104).
2. `FORWARD-MEMBERSHIP-FUNDACAO-20261129.sql` — Fase 1, aditivo. Colunas em
   `user_organizations` e `user_sessions`, helpers `private.user_org_ids()` e
   `private.user_admin_org_ids()`, 4 policies, RPCs `app_my_organizations` e
   `app_switch_organization`, backup `backup_user_organizations_20261129`.
3. `VERIFY-MEMBERSHIP-FUNDACAO-20261129.sql` — Fase 1, somente leitura,
   esperado `situacao = OK`.
4. `ROLLBACK-MEMBERSHIP-FUNDACAO-20261129.sql` — Fase 1, desfaz só objetos
   novos e preserva o backup.

## Gate pendente (0b)

As policies usam `to authenticated`. `SUPABASE_JWT_ROLE = authenticated`
confirmado em **Development**. Em **Production** o valor é secreto e o CLI da
Vercel não permite lê-lo. Se estiver `anon`, trocar `to authenticated` por
`to anon` no FORWARD antes de executar.

## Decisões consolidadas

- `user_organizations` é a tabela canônica de membership — **não criar**
  `organization_members` duplicada.
- Cargo é por vínculo: Pedro é `admin` no Escritório Avante e `lawyer` no
  escritório do Dr. Anderson Alcântara.
- Homologação unificada com **permissões granulares por pessoa** (12 chaves),
  sem perfis `básico`/`avançado` pré-definidos.
- Sem backfill automático de `role_key`: as 2 linhas legadas ficam nulas até
  decisão explícita após medição.
- Break-glass com motivo e expiração; consentimentos LGPD versionados;
  auditoria com `organization_id`.

## Próximos passos (ordem)

1. Usuário roda `VERIFY-ROLES-LEGADOS` e cola o resultado.
2. Usuário confirma Gate 0b.
3. Usuário roda `FORWARD` e depois `VERIFY` (esperado OK).
4. Agente implementa Fase 3 (código): ações `my_organizations` /
   `switch_organization` em `app/api/auth/session/route.ts`, org ativa vinda
   da sessão em `lib/organization.ts`, seletor no login e troca na sidebar.
   Rodar `npx tsc --noEmit` e `npx eslint` antes de commitar.
5. Fase 2 (demo permissions + LGPD), Fase 4 (UI), Fase 5 (pgTAP).
6. Commit/push somente com pedido explícito.

## Restrições operacionais (inalteradas)

- Nenhum SQL executado pelo agente; o usuário roda no SQL Editor.
- Nenhum `UPDATE`/`DELETE` em dados de negócio sem medição e autorização.
- Banco único: `production`/`test` são valores de `environment`.
- Toda rotina declara/filtra `environment` (tabelas de catálogo são globais).
- Nenhuma credencial/chave no chat, docs, commit ou histórico de comando.
