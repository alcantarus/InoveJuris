# P2 — endurecimento além do anon

> **ATUALIZAÇÃO (01/12/2026) — chave ECC:** rotação ES256 concluída e ponte
> HS256 removida. `SUPABASE_JWT_SECRET` não existe mais na Vercel; o JWKS público
> publica apenas a Current `6c2af4e9-bacc-45af-8527-138df3cd8169`
> (`f2a1c7b4…`, `83b7ae9a…` e `c73f6852…` removidas). **Não há mais nada para
> revogar.** **F4b-2c segue pendente.** Falta confirmar o `kid` do token em
> Production/Preview/Development (sem fallback no JWKS). Detalhes:
> `docs/PLANO-EXECUCAO-ECC-20261128.md`.

## Status

- Aplicar no SQL Editor do Supabase, como `postgres`, um arquivo por vez.
- Não usar `run_sql*.js` com service role.
- Validações já confirmadas estão em `../STATUS_SEGURANCA.md`. Não repetir testes OK.
- **Lote 01 CONCLUÍDO em 23/11/2026:** executado pelo **Supabase Support** como
  `supabase_admin` (o `postgres` não pode revogar grants desse dono nem assumir o
  papel — `SET ROLE` -> 42501). Verificação: **0** funções `http_*` para `anon`,
  `postgres_executa=true` e sync DJEN OK em `test`.
- **P2 100% concluído em 23/11/2026:** lotes 01, 02, 03 e onboarding validados.
  Restam apenas os itens adiados, com plano em
  `docs/PLANO-ROTACAO-ECC-E-MULTITENANCY-20261123.md`.

## Ordem

| Ordem | Arquivo | Objetivo | Validação |
|---|---|---|---|
| 1 | `01_http_sem_public.sql` | Revoga `EXECUTE` das funções `http_*` de `PUBLIC`/`anon`/`authenticated` (SSRF); mantém `service_role`, `postgres` e o dono da `djen_fetch` | [x] 0 funções http p/ anon + `postgres` executa `http_get` + sync DJEN OK (23/11/2026) |
| 2 | (código) migração anon → service_role | Rotas de servidor deixam de usar a chave anon | Login + página logada + ação admin OK após deploy |
| 3 | `03_anon_sem_app_auth.sql` | Revoga `EXECUTE` das `app_*` de auth/sessão/admin do `anon` | [x] 2 funções públicas no anon + service_role executa validação |

## Lote 02 — migração anon → service_role (código)

Arquivos alterados (todos RPC para funções `SECURITY DEFINER`, não dependem de RLS):

- `lib/server-auth.ts` (`requireSessionContext`) — usado por quase todas as rotas.
- `lib/supabase-server.ts` (`getSupabaseServer`) — só `auth/session`.
- `app/api/ai/generate/route.ts` — validação de sessão.
- `lib/djen.ts` — `fetchViaSupabaseRpc`.

Pré-requisito: `SUPABASE_SERVICE_ROLE_KEY` na Vercel (confirmado). Typecheck limpo.

Validação do lote 02 (após deploy, 23/11/2026): login e navegação logada OK;
`POST /api/ai/generate` com `kind: dashboard_insight` retornou **503** ("Chave do
Gemini não configurada") — ou seja, não deu 401: a validação de sessão via
service_role (`app_validate_session`) funcionou. Lote 03 liberado.

A chave anon do cliente (`NEXT_PUBLIC_*`) fica.

## Verificação do lote 03

Funções `app_*` ainda executáveis pelo anon (esperado: **apenas 2 linhas** —
`app_mark_onboarding_used` e `app_touch_indicator_token`):

```sql
select p.proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname like 'app\_%'
  and has_function_privilege('anon', p.oid, 'EXECUTE')
order by 1;
```

Servidor ainda executa a validação de sessão (esperado: **true**):

```sql
select has_function_privilege(
  'service_role', 'public.app_validate_session(uuid, text)', 'EXECUTE'
) as service_role_executa;
```

Testes funcionais após o lote 03 (só o que pode ser afetado pela revogação):

- [x] Login: OK.
- [x] Portal do indicador (último acesso): OK.
- [x] Onboarding: link correto `/onboarding/<token>` (botão "Link Onboarding" em
  Clientes). 1ª abertura → formulário; após envio, 2ª abertura do mesmo link →
  "Acesso Inválido / Este link já foi utilizado."
  (`app/onboarding/[token]/page.tsx:74`). O teste anterior usou por engano um
  link de `/portal/indicador/<token>` (tabela `indicator_tokens`), que não tem
  campo `used` e por isso não exibia a mensagem. `app_mark_onboarding_used`
  segue executável pelo `anon`.

## Contexto do lote 01

- Único consumidor de `http_*` é `public.djen_fetch(text)`, `SECURITY DEFINER`
  (roda como `postgres`), host/caminho fixos no DJEN. O `http_get` interno executa
  como `postgres`. (`lib/djen.ts` agora usa service_role; ver lote 02.)
- Nenhum código chama `http_*` diretamente.

## Verificação do lote 01

- [x] Resultado em 23/11/2026: **0 linhas** para `anon`.
- [x] `postgres_executa=true`.

Anon não pode mais executar nenhuma função http (esperado: **0 linhas**):

```sql
select p.proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and (p.proname = 'http' or p.proname like 'http\_%')
  and has_function_privilege('anon', p.oid, 'EXECUTE')
order by 1;
```

Dono da djen_fetch (postgres) ainda executa http_get (esperado: **true**):

```sql
select has_function_privilege('postgres', 'public.http_get(character varying)', 'EXECUTE') as postgres_executa;
```

## Teste funcional (único fluxo afetado)

- [x] Em `test`: Publicações → Sincronizar (SyncModal) → a sincronização DJEN
  retornou **1 publicação** em 23/11/2026, sem `42501`.

## Próximos itens de P2

- Adiados com plano documentado em
  `docs/PLANO-ROTACAO-ECC-E-MULTITENANCY-20261123.md`:
  - ~~Rotação da chave ECC/ES256.~~ **Concluída em 01/12.**
  - `organization_id` / multitenancy real.
