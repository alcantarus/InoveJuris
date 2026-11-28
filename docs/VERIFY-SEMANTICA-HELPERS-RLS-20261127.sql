-- ============================================================================
-- VERIFY — semântica dos helpers de RLS (somente leitura)
-- 27/11/2026
--
-- Cenários de claim simulados com GUC de escopo de transação (true) e
-- ROLLBACK no fim. Nenhuma configuração persiste, nenhum dado é alterado.
-- Banco único; production/test são rótulos de environment.
-- ============================================================================

begin;

with
cfg_prod as materialized (
  select set_config(
    'request.jwt.claims',
    '{"organization_id":"eaf29983-1998-40a4-bd07-03ea09b4adfa","environment":"production","role":"authenticated","sub":"2"}',
    true
  ) as cfg
),
val_prod as materialized (
  select public._rls_organization_id() as org from cfg_prod
),
cfg_test as materialized (
  select set_config(
    'request.jwt.claims',
    '{"organization_id":"cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd","environment":"test","role":"authenticated","sub":"2"}',
    true
  ) as cfg
  from val_prod
),
val_test as materialized (
  select public._rls_organization_id() as org from cfg_test
),
-- Sem claim, com o GUC legado preenchido de propósito: se a função ainda
-- lesse custom.organization_id, este cenário retornaria a org de produção.
cfg_sem as materialized (
  select set_config('custom.organization_id', 'eaf29983-1998-40a4-bd07-03ea09b4adfa', true) as guc_legado,
         set_config('request.jwt.claims', '{}', true) as cfg
  from val_test
),
val_sem as materialized (
  select public._rls_organization_id() as org from cfg_sem
),
cfg_invalida as materialized (
  select set_config(
    'request.jwt.claims',
    '{"organization_id":"nao-e-uuid","environment":"production","role":"authenticated","sub":"2"}',
    true
  ) as cfg
  from val_sem
),
val_invalida as materialized (
  select public._rls_organization_id() as org from cfg_invalida
),
meta as materialized (
  select
    p.proname,
    pg_get_functiondef(p.oid) as def
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('_rls_organization_id', '_rls_test_shared')
),
cfg_canonical as materialized (
  select (s.value->>'mode') = 'shared' as modo_shared
    from public.system_settings s
   -- O trigger trg_fill_organization_id preenche organization_id no INSERT;
   -- o helper deliberadamente NÃO filtra por essa coluna.
   where s.key = 'tenant_test_scope'
     and s.environment = 'production'
)
select jsonb_pretty(jsonb_build_object(
  'ambiente_declarado', 'production + test',
  'verificado_em', now(),

  'org_producao', (select org = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid from val_prod),
  'org_teste', (select org = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid from val_test),
  'sem_claim_retorna_nulo', (select org is null from val_sem),
  'claim_invalida_retorna_nulo', (select org is null from val_invalida),
  'guc_legado_ignorado', (select org is null from val_sem),

  'usa_jwt_claims', (
    select bool_and(def like '%_rls_claims%')
      from meta where proname = '_rls_organization_id'
  ),
  'nao_usa_guc_legado', (
    select bool_and(def not like '%custom.organization_id%')
      from meta where proname = '_rls_organization_id'
  ),
  'retorna_uuid', (
    select pg_get_function_result(oid) = 'uuid'
      from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = '_rls_organization_id'
  ),
  'shared_le_config_canonical', (
    select bool_and(def like '%tenant_test_scope%' and def like '%production%')
      from meta where proname = '_rls_test_shared'
  ),
  'modo_shared_config', coalesce((select modo_shared from cfg_canonical), false),
  'shared_retorna_config', public._rls_test_shared() = coalesce((select modo_shared from cfg_canonical), false),

  'execute_anon', (
    select bool_and(has_function_privilege('anon', oid, 'EXECUTE'))
      from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname in ('_rls_organization_id', '_rls_test_shared')
  ),
  'execute_authenticated', (
    select bool_and(has_function_privilege('authenticated', oid, 'EXECUTE'))
      from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname in ('_rls_organization_id', '_rls_test_shared')
  ),
  'policies_teste_compartilhado', (
    select count(*) from pg_policies
     where schemaname = 'public'
       and policyname = 'P0 tenant teste compartilhado'
  ),

  'situacao', case when
       (select org = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid from val_prod)
   and (select org = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid from val_test)
   and (select org is null from val_sem)
   and (select org is null from val_invalida)
   and (select bool_and(def like '%_rls_claims%') from meta where proname = '_rls_organization_id')
   and (select bool_and(def not like '%custom.organization_id%') from meta where proname = '_rls_organization_id')
   and (select bool_and(def like '%tenant_test_scope%' and def like '%production%') from meta where proname = '_rls_test_shared')
   and public._rls_test_shared() = coalesce((select modo_shared from cfg_canonical), false)
   and (select bool_and(has_function_privilege('anon', oid, 'EXECUTE')) from pg_proc where pronamespace='public'::regnamespace and proname in ('_rls_organization_id','_rls_test_shared'))
   and (select bool_and(has_function_privilege('authenticated', oid, 'EXECUTE')) from pg_proc where pronamespace='public'::regnamespace and proname in ('_rls_organization_id','_rls_test_shared'))
  then 'OK' else 'FALHA' end
)) as resumo;

rollback;
