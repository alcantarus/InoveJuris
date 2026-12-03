-- VERIFY — Fase 3D Lote 3: RLS desenho próprio PRODUÇÃO - organizations — 03/12/2026
-- Somente leitura.
with found as (
  select policyname, permissive, cmd, roles, qual, with_check
  from pg_policies
  where schemaname = 'public' and tablename = 'organizations'
),
grants_chk as (
  select
    has_table_privilege('anon','public.organizations','SELECT') as anon_select,
    has_table_privilege('authenticated','public.organizations','SELECT') as auth_select
)
select
  case
    when (select count(*) from found) >= 4
     and (select count(*) from found where policyname = 'L3 prod organizations select') = 1
     and (select count(*) from found where policyname = 'L3 prod organizations insert') = 1
     and (select count(*) from found where policyname = 'L3 prod organizations update') = 1
     and (select count(*) from found where policyname = 'L3 prod organizations delete') = 1
     and (select count(*) from found where policyname = 'P0 somente leitura') = 0
     and (select anon_select from grants_chk) = true
     and (select auth_select from grants_chk) = true
    then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from found) as policies_total,
  (select anon_select from grants_chk) as anon_select,
  (select auth_select from grants_chk) as auth_select,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_organizations_20261203) as backup_rows;