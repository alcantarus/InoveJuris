-- VERIFY — FASE 3D / LOTE 1B-OVERRIDES (SOMENTE LEITURA)
-- Data: 02/12/2026
-- Rode DEPOIS do FORWARD-FASE3D-LOTE1B-OVERRIDES-20261202.sql.
--
-- Prova:
--   1. Não sobrou override órfão em produção.
--   2. O backup capturou os overrides removidos.
--   3. As 3 funções têm o marcador de endurecimento.
--   4. Teste comportamental: o usuário que tinha override órfão
--      NÃO recebe mais aquelas chaves em produção,
--      mas CONTINUA com acesso na demo (vínculo ativo).
--
-- Somente leitura: begin ... rollback, uma linha JSONB em "verify".

begin;

with
-- Usuário/empresa exatos de onde o override órfão foi removido.
orfao_origem as (
  select b.user_id, b.organization_id
    from public.backup_fase3d_lote1b_overrides_20261202 b
   order by b.user_id, b.organization_id
   limit 1
),
orfao_user as (
  select user_id from orfao_origem
),
prod_org as (
  select o.id, o.name
    from public.organizations o
   where o.id = (select organization_id from orfao_origem)
),
-- Empresa demo onde ele MANTÉM vínculo ativo (não necessariamente a primeira).
demo_org as (
  select o.id, o.name
    from public.organizations o
    join public.user_organizations uo
      on uo.organization_id = o.id
     and uo.user_id = (select user_id from orfao_user)
     and uo.is_active
   where coalesce(o.is_demo, false)
   order by o.created_at
   limit 1
),
orfaos_restantes as (
  select count(*) as qtd
    from public.user_permission_overrides o
    join public.organizations org on org.id = o.organization_id
   where not coalesce(org.is_demo, false)
     and not exists (
       select 1 from public.user_organizations uo
        where uo.user_id = o.user_id
          and uo.organization_id = o.organization_id
          and uo.is_active
     )
),
overrides_producao as (
  select count(*) as qtd
    from public.user_permission_overrides o
    join public.organizations org on org.id = o.organization_id
   where not coalesce(org.is_demo, false)
),
overrides_demo as (
  select count(*) as qtd
    from public.user_permission_overrides o
    join public.organizations org on org.id = o.organization_id
   where coalesce(org.is_demo, false)
),
backup_qtd as (
  select count(*) as qtd from public.backup_fase3d_lote1b_overrides_20261202
),
marcadores as (
  select p.proname,
         position('[LOTE1B-OVERRIDES]' in pg_get_functiondef(p.oid)) > 0 as ok
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('user_can', 'user_can_for', 'user_permissions_for')
),
teste_prod as (
  select
    coalesce(
      public.user_permissions_for(
        (select user_id from orfao_user), (select id from prod_org)
      ),
      '{}'::text[]
    ) as keys,
    coalesce(
      public.user_can_for(
        (select user_id from orfao_user), (select id from prod_org), 'clients.read'
      ),
      false
    ) as clients_read
),
teste_demo as (
  select
    coalesce(
      array_length(
        public.user_permissions_for(
          (select user_id from orfao_user), (select id from demo_org)
        ), 1
      ), 0
    ) as keys_qtd,
    coalesce(
      public.user_can_for(
        (select user_id from orfao_user), (select id from demo_org), 'clients.read'
      ),
      false
    ) as clients_read
),
demo_membro_ativo as (
  select exists (
    select 1
      from public.user_organizations uo
     where uo.user_id = (select user_id from orfao_user)
       and uo.organization_id = (select id from demo_org)
       and uo.is_active
  ) as ativo
)
select jsonb_build_object(
  'etapa', 'FASE3D_LOTE1B_OVERRIDES_VERIFY',
  'somente_leitura', true,
  'medido_em', now(),
  'backup_capturado', (select qtd from backup_qtd),
  'orfaos_producao_restantes', (select qtd from orfaos_restantes),
  'overrides_producao_total', (select qtd from overrides_producao),
  'overrides_demo_total', (select qtd from overrides_demo),
  'funcoes_endurecidas', coalesce((
    select jsonb_agg(jsonb_build_object('funcao', m.proname, 'ok', m.ok) order by m.proname)
      from marcadores m
  ), '[]'::jsonb),
  'funcoes_ok', (select count(*) from marcadores where ok),
  'teste_orfao', jsonb_build_object(
    'user_id', (select user_id from orfao_user),
    'prod_keys', (select to_jsonb(tp.keys) from teste_prod tp),
    'prod_clients_read', (select tp.clients_read from teste_prod tp),
    'demo_membro_ativo', (select dma.ativo from demo_membro_ativo dma),
    'demo_keys_qtd', (select td.keys_qtd from teste_demo td),
    'demo_clients_read', (select td.clients_read from teste_demo td)
  ),
  'situacao', case
    when (select qtd from orfaos_restantes) > 0 then 'FALHA_ORFAOS'
    when (select count(*) from marcadores where ok) <> 3 then 'FALHA_HELPERS'
    when coalesce((select tp.clients_read from teste_prod tp), false) then 'FALHA_TESTE_PROD'
    when (select dma.ativo from demo_membro_ativo dma)
     and coalesce((select td.keys_qtd from teste_demo td), 0) = 0 then 'FALHA_DEMO'
    else 'OK'
  end
) as verify;

rollback;
