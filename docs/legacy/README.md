# Legacy — scripts de reparo com `exec_sql`

Estes arquivos eram scripts avulsos na raiz do repositório, usados antigamente
para reparos/manutenção direta no banco. Foram movidos para cá em 27/11/2026
(passo 4 do `docs/ROADMAP-MULTITENANT-20261127.md`).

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

Histórico preservado com `git mv`.
