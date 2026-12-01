# Legacy — scripts de reparo com `exec_sql`

Estes arquivos eram scripts avulsos na raiz do repositório, usados antigamente
para reparos/manutenção direta no banco. Foram movidos para cá em 27/11/2026
(passo 4 do `docs/ROADMAP-MULTITENANT-20261127.md`). Em 01/12/2026 foram
movidos também os scripts que ainda criavam/chamavam `exec_sql` e os dois
`supabase_migrations*.sql`.

## Aviso

- **Não execute.** Eles chamam a RPC `exec_sql`, que hoje só é executável por
  `service_role` (F3 revogou `anon`/`authenticated`/`public`).
- **Não fazem parte do bundle/deploy** — estão fora de `app/` e não são
  importados pela aplicação.
- Não alteram dados automaticamente; a execução é manual e explícita.
- Para qualquer necessidade atual, use um `FORWARD`/`VERIFY`/`ROLLBACK` em
  `docs/*.sql`, executado pelo usuário no SQL Editor.

## Arquivos

- `add_column.js`, `add_column-1.js`
- `add_columns_safe.ts`, `add_columns_safe-1.ts`
- `check_rls.ts`, `check_rls-1.ts`
- `fix_rpc.ts`, `fix_rpc-1.ts`
- `fix_triggers_env.ts`, `fix_triggers_env-1.ts`
- `fix_triggers_exec.ts`, `fix_triggers_exec-1.ts`
- `fix_rpc_script.js`, `fix_rpc_script-1.js` (criavam/chamavam `exec_sql`)
- `query_function.js`, `query_function-1.js` (continham chave anon hardcoded)
- `run_sql.js`, `run_sql-1.js` (chamavam `exec_sql`)
- `supabase_migrations.sql`, `supabase_migrations-1.sql` (migrações antigas;
  **recriam policies permissivas em `system_settings`** — não executar)

Histórico preservado com `git mv`.

## Ainda na raiz (tratar como legado)

- `local-agent.js`, `local-agent-1.js`: agendador local de backup. Leem
  `system_settings` e devem rodar com `SUPABASE_SERVICE_ROLE_KEY`, nunca com a
  chave anon, porque a leitura de `system_settings` foi fechada para
  `anon`/`authenticated` em 01/12/2026. Não foram movidos para não quebrar
  quem ainda os executa; a recomendação é migrar o agendamento para uma rota
  de servidor ou aposentá-los.
