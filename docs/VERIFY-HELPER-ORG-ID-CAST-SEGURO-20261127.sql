-- VERIFY — cast seguro em _rls_organization_id() (somente leitura)
-- 27/11/2026

begin;

with
cfg_valida as materialized (
  select set_config(
    'request.jwt.claims',
    '{"organization_id":"eaf29983-1998-40a4-bd07-03ea09b4adfa","environment":"production","role":"authenticated","sub":"2"}',
    true
  ) as cfg
),
val_valida as materialized (
  select public._rls_organization_id() as org from cfg_valida
),
cfg_sem as materialized (
  select set_config('custom.organization_id', 'eaf29983-1998-40a4-bd07-03ea09b4adfa', true) as legado,
         set_config('request.jwt.claims', '{}', true) as cfg
  from val_valida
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
)
select jsonb_pretty(jsonb_build_object(
  'ambiente_declarado', 'production + test',
  'verificado_em', now(),
  'cenario_valido', (select org = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid from val_valida),
  'sem_claim_retorna_null', (select org is null from val_sem),
  'claim_invalida_retorna_null', (select org is null from val_invalida),
  'guc_legado_ignorado', (select org is null from val_sem),
  'def_com_cast_seguro', (
    select pg_get_functiondef(p.oid) like '%invalid_text_representation%'
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname = '_rls_organization_id'
  ),
  'backup_capturado', exists (
    select 1 from public.backup_func_org_id_cast_20261127 where id = 1
  ),
  'situacao', case when
       (select org = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid from val_valida)
   and (select org is null from val_sem)
   and (select org is null from val_invalida)
   and exists (
         select 1 from pg_proc p
          where p.pronamespace = 'public'::regnamespace
            and p.proname = '_rls_organization_id'
            and pg_get_functiondef(p.oid) like '%invalid_text_representation%'
       )
   and exists (select 1 from public.backup_func_org_id_cast_20261127 where id = 1)
  then 'OK' else 'FALHA' end
)) as resumo;

rollback;
